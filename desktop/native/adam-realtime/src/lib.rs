//! The Node interface (N-API, so one build per platform loads in Node and in Electron).
//!
//! Values cross as JSON strings: the surface is small and this keeps the binding to plain types.

pub mod auth;
pub mod client;

use std::sync::Arc;

use napi::Error;
use napi::Result;
use napi_derive::napi;
use tokio::sync::Mutex;

fn fail(error: anyhow::Error) -> Error {
    Error::from_reason(format!("{error:#}"))
}

/// `{ signedIn, type?, email? }` for the Codex sign-in in the profile folder `home` (default:
/// `$CODEX_HOME`, else `~/.codex`).
#[napi]
pub async fn account(home: Option<String>) -> Result<String> {
    Ok(auth::account(home.as_deref())
        .await
        .map_err(fail)?
        .to_string())
}

/// Codex's built-in voices as JSON: `{ v1, v2, v3, defaultV1, defaultV2 }`, as
/// `thread/realtime/listVoices` answers.
#[napi]
pub fn voices() -> Result<String> {
    serde_json::to_string(&codex_protocol::protocol::RealtimeVoicesList::builtin())
        .map_err(|e| Error::from_reason(e.to_string()))
}

#[napi]
pub struct Login {
    url: String,
    server: Mutex<Option<codex_login::LoginServer>>,
    cancel: codex_login::ShutdownHandle,
}

/// Starts Codex's own browser sign-in. Must be called from an async context (a napi async fn or
/// the tokio runtime), since the login server runs on it.
#[napi]
pub async fn start_login(open_browser: Option<bool>, home: Option<String>) -> Result<Login> {
    let server =
        auth::start_login(open_browser.unwrap_or(true), home.as_deref()).map_err(fail)?;
    Ok(Login {
        url: server.auth_url.clone(),
        cancel: server.cancel_handle(),
        server: Mutex::new(Some(server)),
    })
}

#[napi]
impl Login {
    #[napi(getter)]
    pub fn url(&self) -> String {
        self.url.clone()
    }

    /// Resolves once the browser has come back and the sign-in is stored.
    #[napi]
    pub async fn wait(&self) -> Result<()> {
        let Some(server) = self.server.lock().await.take() else {
            return Err(Error::from_reason("already waited for"));
        };
        server
            .block_until_done()
            .await
            .map_err(|e| Error::from_reason(format!("sign-in failed: {e}")))
    }

    #[napi]
    pub fn cancel(&self) {
        self.cancel.shutdown();
    }
}

#[napi]
pub struct Call {
    inner: Arc<client::Call>,
}

/// Opens a call. `options` is JSON: `{ sdp, auth?, instructions?, userFirstName?, initialItems?,
/// delegationAckFiller?, model?, voice?, sessionId?, sidebandBaseUrl? }`, with `auth` either
/// `{ kind: "codex", home? }` (the default) or `{ kind: "apiKey", key, baseUrl }`. Without
/// `instructions` the voice gets Codex's own realtime prompt.
#[napi]
pub async fn open_call(options: String) -> Result<Call> {
    let options: client::CallOptions = serde_json::from_str(&options)
        .map_err(|e| Error::from_reason(format!("call options: {e}")))?;
    let inner = client::Call::open(options).await.map_err(fail)?;
    Ok(Call {
        inner: Arc::new(inner),
    })
}

#[napi]
impl Call {
    /// The answer SDP for the peer that made the offer.
    #[napi(getter)]
    pub fn sdp(&self) -> String {
        self.inner.sdp.clone()
    }

    #[napi(getter)]
    pub fn call_id(&self) -> String {
        self.inner.call_id.clone()
    }

    /// The next event as JSON, or null once the call has closed.
    #[napi]
    pub async fn next_event(&self) -> Result<Option<String>> {
        Ok(self.inner.next_event().await.map(|event| event.to_string()))
    }

    #[napi]
    pub async fn append_text(&self, role: String, text: String) -> Result<()> {
        self.inner.append_text(&role, text).await.map_err(fail)
    }

    #[napi]
    pub async fn append_speech(&self, text: String) -> Result<()> {
        self.inner.append_speech(text).await.map_err(fail)
    }

    #[napi]
    pub async fn stop(&self) -> Result<()> {
        self.inner.stop().await;
        Ok(())
    }
}
