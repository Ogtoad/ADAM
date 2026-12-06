//! The realtime call itself: Codex's own call client and sideband websocket (`codex-api`), given
//! a provider, credentials and transport by Codex's own request setup (`codex-model-provider`).
//!
//! This is what `codex-core` does in `realtime_conversation.rs` and `client.rs` for a v3 WebRTC
//! call, without a `Session`: no Codex thread, no handoff into a Codex turn. A delegation the
//! voice model makes is an event for the caller to act on.

use std::sync::Arc;
use std::time::Duration;

use anyhow::Context;
use anyhow::Result;
use anyhow::anyhow;
use codex_api::RealtimeCallClient;
use codex_api::RealtimeContextAppendChannel;
use codex_api::RealtimeEventParser;
use codex_api::RealtimeSessionConfig;
use codex_api::RealtimeSessionMode;
use codex_api::RealtimeTranscriptState;
use codex_api::RealtimeWebsocketClient;
use codex_api::RealtimeWebsocketConnection;
use codex_api::RealtimeWebsocketWriter;
use codex_api::build_session_headers;
use codex_login::default_client::add_originator_header;
use codex_login::default_client::default_headers;
use codex_login::default_client::originator;
use codex_model_provider::resolve_request;
use codex_protocol::protocol::ConversationTextParams;
use codex_protocol::protocol::ConversationTextRole;
use codex_protocol::protocol::RealtimeEvent;
use codex_protocol::protocol::RealtimeOutputModality;
use codex_protocol::protocol::RealtimeVoice;
use codex_protocol::protocol::RealtimeVoicesList;
use http::HeaderMap;
use http::HeaderValue;
use serde::Deserialize;
use serde_json::Value;
use serde_json::json;
use tokio::sync::Mutex;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;

use crate::auth::AuthSource;

/// `DEFAULT_FRAMELESS_REALTIME_MODEL` in codex-core.
const DEFAULT_MODEL: &str = "gpt-live-1-codex";
const DEFAULT_SIDEBAND_BASE_URL: &str = "https://api.openai.com/v1";
const REALTIME_CALLS_ENDPOINT: &str = "/realtime/calls";
/// `STANDALONE_HANDOFF_ID` in codex-core: the id speech not tied to a delegation is sent under.
const STANDALONE_HANDOFF_ID: &str = "codex";
const EVENT_QUEUE: usize = 256;
const CLOSE_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CallOptions {
    /// The WebRTC offer of the peer that carries the audio.
    pub sdp: String,
    #[serde(default)]
    pub auth: AuthSource,
    /// What the voice model is told. Absent: Codex's own realtime prompt, as stock Codex gives
    /// it when a client sends none (core: `prepare_realtime_backend_prompt`).
    pub instructions: Option<String>,
    /// The name Codex's own prompt calls the user by.
    pub user_first_name: Option<String>,
    /// Earlier turns the session starts with: `[{ role, text }]`.
    #[serde(default)]
    pub initial_items: Vec<InitialItem>,
    pub delegation_ack_filler: Option<bool>,
    pub model: Option<String>,
    /// A voice by its wire name, as `thread/realtime/listVoices` gives them.
    pub voice: Option<String>,
    pub session_id: Option<String>,
    /// Where the sideband websocket connects. Default: the OpenAI realtime API.
    pub sideband_base_url: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct InitialItem {
    pub role: String,
    pub text: String,
}

fn text_role(role: &str) -> Result<ConversationTextRole> {
    match role {
        "user" => Ok(ConversationTextRole::User),
        "developer" => Ok(ConversationTextRole::Developer),
        "assistant" => Ok(ConversationTextRole::Assistant),
        other => Err(anyhow!("unknown role {other}")),
    }
}

/// Core's `prepare_realtime_backend_prompt`, with the name given instead of read from the system.
fn default_instructions(user_first_name: Option<&str>) -> String {
    let name = user_first_name
        .and_then(|name| name.split_whitespace().next())
        .unwrap_or("there");
    codex_prompts::BACKEND_PROMPT
        .trim_end()
        .replace("{{ user_first_name }}", name)
}

pub struct Call {
    pub sdp: String,
    pub call_id: String,
    writer: RealtimeWebsocketWriter,
    connection: RealtimeWebsocketConnection,
    events: Mutex<mpsc::Receiver<Value>>,
    pump: JoinHandle<()>,
}

/// What core's `realtime_request_headers` and `build_session_headers` put on a v3 WebRTC call.
fn call_headers(session_id: &str) -> Result<HeaderMap> {
    let mut headers = HeaderMap::new();
    headers.insert("openai-alpha", HeaderValue::from_static("quicksilver=v2"));
    headers.insert("x-session-id", HeaderValue::from_str(session_id)?);
    add_originator_header(&mut headers, originator().value.as_str());
    headers.extend(build_session_headers(
        Some(session_id.to_string()),
        Some(session_id.to_string()),
    ));
    Ok(headers)
}

fn voice(name: Option<&str>) -> Result<RealtimeVoice> {
    match name {
        None => Ok(RealtimeVoicesList::builtin().default_v1),
        Some(name) => serde_json::from_value(Value::String(name.to_string()))
            .with_context(|| format!("unknown voice {name}")),
    }
}

/// One event of the call as Adam reads it. Audio is not here: it travels on the WebRTC peer.
fn event_json(event: RealtimeEvent) -> Option<Value> {
    Some(match event {
        RealtimeEvent::AudioOut(_) => return None,
        RealtimeEvent::SessionUpdated {
            realtime_session_id,
            ..
        } => json!({ "type": "session.updated", "sessionId": realtime_session_id }),
        RealtimeEvent::InputAudioSpeechStarted(_) => json!({ "type": "input.speech.started" }),
        RealtimeEvent::InputTranscriptDelta(delta) => {
            json!({ "type": "transcript.delta", "role": "user", "delta": delta.delta })
        }
        RealtimeEvent::InputTranscriptDone(done) => {
            json!({ "type": "transcript.done", "role": "user", "text": done.text })
        }
        RealtimeEvent::OutputTranscriptDelta(delta) => {
            json!({ "type": "transcript.delta", "role": "assistant", "delta": delta.delta })
        }
        RealtimeEvent::OutputTranscriptDone(done) => {
            json!({ "type": "transcript.done", "role": "assistant", "text": done.text })
        }
        RealtimeEvent::HandoffRequested(handoff) => json!({
            "type": "delegation.created",
            "handoffId": handoff.handoff_id,
            "itemId": handoff.item_id,
            "inputTranscript": handoff.input_transcript,
            "activeTranscript": handoff.active_transcript,
        }),
        RealtimeEvent::ConversationItemAdded(item) => json!({ "type": "item.added", "item": item }),
        RealtimeEvent::ConversationItemDone { item_id } => {
            json!({ "type": "item.done", "itemId": item_id })
        }
        RealtimeEvent::ResponseCreated(_) => json!({ "type": "response.created" }),
        RealtimeEvent::ResponseCancelled(cancelled) => {
            json!({ "type": "response.cancelled", "responseId": cancelled.response_id })
        }
        RealtimeEvent::ResponseDone(_) => json!({ "type": "response.done" }),
        RealtimeEvent::NoopRequested(_) => json!({ "type": "noop" }),
        RealtimeEvent::Error(message) => json!({ "type": "error", "message": message }),
        // Core's own display history; nothing produces it without a Session.
        RealtimeEvent::HistoryItemStarted(_)
        | RealtimeEvent::HistoryTranscriptDelta { .. }
        | RealtimeEvent::HistoryItemCompleted(_) => return None,
    })
}

impl Call {
    pub async fn open(options: CallOptions) -> Result<Self> {
        let CallOptions {
            sdp,
            auth,
            instructions,
            user_first_name,
            initial_items,
            delegation_ack_filler,
            model,
            voice: voice_name,
            session_id,
            sideband_base_url,
        } = options;
        let source = auth.resolve().await?;
        let factory = crate::auth::http_client_factory();

        let provider = source.provider(/*base_url*/ None);
        let setup = resolve_request(
            provider.as_ref(),
            /*scope*/ None,
            /*routing*/ None,
            factory,
        )
        .await
        .map_err(|e| anyhow!("resolving the call request: {e}"))?;

        // Call creation and its sideband share the credentials (core: `realtime_client_setup`
        // with `call_setup`), on the realtime API host.
        let sideband_base_url = sideband_base_url
            .or_else(|| source.sideband_base_url())
            .unwrap_or_else(|| DEFAULT_SIDEBAND_BASE_URL.to_string());
        let sideband_provider = source
            .provider(Some(sideband_base_url.clone()))
            .api_provider_for_auth(setup.auth.as_ref())
            .map_err(|e| anyhow!("resolving the sideband: {e}"))?;

        let session_id = session_id.unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        let initial_items = initial_items
            .into_iter()
            .map(|item| {
                Ok(ConversationTextParams {
                    role: text_role(&item.role)?,
                    text: item.text,
                })
            })
            .collect::<Result<Vec<_>>>()?;
        let session_config = RealtimeSessionConfig {
            instructions: instructions
                .unwrap_or_else(|| default_instructions(user_first_name.as_deref())),
            initial_items,
            delegation_ack_filler,
            model: Some(model.unwrap_or_else(|| DEFAULT_MODEL.to_string())),
            session_id: Some(session_id.clone()),
            event_parser: RealtimeEventParser::FramelessBidi,
            session_mode: RealtimeSessionMode::Conversational,
            output_modality: RealtimeOutputModality::Audio,
            voice: voice(voice_name.as_deref())?,
        };
        let extra_headers = call_headers(&session_id)?;

        let transport = setup
            .http_transport(REALTIME_CALLS_ENDPOINT)
            .map_err(|e| anyhow!("building the call transport: {e}"))?;
        let created = RealtimeCallClient::new(
            transport,
            setup.api_provider.clone(),
            Arc::clone(&setup.api_auth),
        )
        .create_with_session_and_headers(sdp, session_config.clone(), extra_headers.clone())
        .await
        .map_err(|e| anyhow!("creating the call: {e}"))?;

        let mut sideband_headers = sideband_provider.headers.clone();
        sideband_headers.extend(extra_headers);
        let connection =
            RealtimeWebsocketClient::new(sideband_provider, setup.http_client_factory.clone())
                .with_webrtc_sideband_base_url(sideband_base_url)
                .with_auth(Arc::clone(&setup.api_auth))
                .connect_webrtc_sideband(
                    session_config,
                    &created.call_id,
                    sideband_headers,
                    default_headers(),
                    RealtimeTranscriptState::default(),
                )
                .await
                .map_err(|e| anyhow!("connecting the sideband: {e}"))?;

        let (tx, rx) = mpsc::channel(EVENT_QUEUE);
        let events = connection.events();
        let pump = tokio::spawn(async move {
            loop {
                let value = match events.next_event().await {
                    Ok(Some(event)) => match event_json(event) {
                        Some(value) => value,
                        None => continue,
                    },
                    Ok(None) => json!({ "type": "closed" }),
                    Err(e) => json!({ "type": "closed", "error": e.to_string() }),
                };
                let closed = value["type"] == "closed";
                if tx.send(value).await.is_err() || closed {
                    break;
                }
            }
        });

        Ok(Self {
            sdp: created.sdp,
            call_id: created.call_id,
            writer: connection.writer(),
            connection,
            events: Mutex::new(rx),
            pump,
        })
    }

    /// The next event, or `None` once the call has closed and its last event was read.
    pub async fn next_event(&self) -> Option<Value> {
        self.events.lock().await.recv().await
    }

    /// Text put into the conversation as the user, the developer or the assistant.
    pub async fn append_text(&self, role: &str, text: String) -> Result<()> {
        let role = text_role(role)?;
        self.writer
            .send_conversation_item_create(text, role)
            .await
            .map_err(|e| anyhow!("appending text: {e}"))
    }

    /// Text for the voice to say (core: `append_speech`, the v3 branch).
    pub async fn append_speech(&self, text: String) -> Result<()> {
        if text.trim().is_empty() {
            return Ok(());
        }
        self.writer
            .clone()
            .with_context_append_channel(RealtimeContextAppendChannel::Speakable)
            .send_standalone_handoff(STANDALONE_HANDOFF_ID.to_string(), text)
            .await
            .map_err(|e| anyhow!("appending speech: {e}"))
    }

    /// Ends the session and closes the sideband.
    pub async fn stop(&self) {
        let _ = tokio::time::timeout(CLOSE_TIMEOUT, self.connection.close()).await;
        self.pump.abort();
    }
}
