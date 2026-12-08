//! Where a call's credentials and endpoint come from. Two sources behind one shape:
//!
//! - `codex`: the user's Codex sign-in (`codex-login`, the same `auth.json` stock Codex reads and
//!   writes), on Codex's own provider.
//! - `apiKey`: a bearer key and a base URL of the caller's choosing.

use std::path::PathBuf;
use std::sync::Arc;

use anyhow::Context;
use anyhow::Result;
use anyhow::anyhow;
use codex_http_client::HttpClientFactory;
use codex_http_client::OutboundProxyPolicy;
use codex_login::AuthCredentialsStoreMode;
use codex_login::AuthKeyringBackendKind;
use codex_login::AuthManager;
use codex_login::AuthRouteConfig;
use codex_login::CLIENT_ID;
use codex_login::LoginServer;
use codex_login::ServerOptions;
use codex_login::run_login_server;
use codex_model_provider::ProviderAuthContext;
use codex_model_provider::SharedModelProvider;
use codex_model_provider::create_model_provider;
use codex_model_provider_info::ModelProviderInfo;
use serde::Deserialize;
use serde_json::Value;
use serde_json::json;

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum AuthSource {
    Codex {
        /// The Codex profile folder holding `auth.json`. Default: `$CODEX_HOME`, else `~/.codex`.
        #[serde(default)]
        home: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    ApiKey {
        key: String,
        /// The API the call is created on, e.g. `https://api.openai.com/v1`.
        base_url: String,
    },
}

impl Default for AuthSource {
    fn default() -> Self {
        AuthSource::Codex { home: None }
    }
}

pub enum Resolved {
    Codex(ProviderAuthContext),
    ApiKey { key: String, base_url: String },
}

pub fn codex_home(home: Option<&str>) -> Result<PathBuf> {
    if let Some(home) = home.filter(|home| !home.is_empty()) {
        return Ok(PathBuf::from(home));
    }
    if let Some(home) = std::env::var_os("CODEX_HOME") {
        return Ok(PathBuf::from(home));
    }
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .context("no home directory")?;
    Ok(PathBuf::from(home).join(".codex"))
}

pub fn http_client_factory() -> HttpClientFactory {
    HttpClientFactory::new(OutboundProxyPolicy::ReqwestDefault)
}

fn route_config() -> AuthRouteConfig {
    AuthRouteConfig::from_http_client_factory(http_client_factory())
}

pub async fn auth_manager(home: Option<&str>) -> Result<Arc<AuthManager>> {
    Ok(AuthManager::shared(
        codex_home(home)?,
        /*enable_codex_api_key_env*/ false,
        AuthCredentialsStoreMode::File,
        /*forced_chatgpt_workspace_id*/ None,
        /*chatgpt_base_url*/ None,
        AuthKeyringBackendKind::Direct,
        route_config(),
    )
    .await)
}

/// Who is signed in to Codex, without any credential.
pub async fn account(home: Option<&str>) -> Result<Value> {
    let Some(auth) = auth_manager(home).await?.auth().await else {
        return Ok(json!({ "signedIn": false }));
    };
    Ok(json!({
        "signedIn": true,
        "type": if auth.is_chatgpt_auth() { "chatgpt" } else { "apiKey" },
        "email": auth.get_account_email(),
    }))
}

/// Starts Codex's own browser sign-in on its loopback port. The URL is for the user's browser;
/// `wait` resolves when the callback has been handled and `auth.json` is written.
pub fn start_login(open_browser: bool, home: Option<&str>) -> Result<LoginServer> {
    let mut options = ServerOptions::new(
        codex_home(home)?,
        CLIENT_ID.to_string(),
        /*forced_chatgpt_workspace_id*/ None,
        AuthCredentialsStoreMode::File,
        AuthKeyringBackendKind::Direct,
        route_config(),
    );
    options.open_browser = open_browser;
    run_login_server(options).map_err(|e| anyhow!("starting the sign-in: {e}"))
}

impl AuthSource {
    pub async fn resolve(self) -> Result<Resolved> {
        match self {
            AuthSource::Codex { home } => {
                let credentials = auth_manager(home.as_deref()).await?;
                if credentials.auth().await.is_none() {
                    return Err(anyhow!("not signed in to Codex"));
                }
                Ok(Resolved::Codex(ProviderAuthContext {
                    credentials,
                    runtime_auth: None,
                }))
            }
            AuthSource::ApiKey { key, base_url } => Ok(Resolved::ApiKey { key, base_url }),
        }
    }
}

impl Resolved {
    /// The provider a request is resolved on. `base_url` overrides where it points (the sideband).
    pub fn provider(&self, base_url: Option<String>) -> SharedModelProvider {
        match self {
            // As core's `realtime_client_setup`: the OpenAI provider, first-party auth.
            Resolved::Codex(context) => {
                let mut info = ModelProviderInfo::create_openai_provider(base_url);
                info.requires_openai_auth = true;
                context.model_provider(info)
            }
            Resolved::ApiKey {
                key,
                base_url: own,
            } => {
                let mut info =
                    ModelProviderInfo::create_openai_provider(Some(base_url.unwrap_or(own.clone())));
                info.requires_openai_auth = false;
                info.experimental_bearer_token = Some(key.clone().into());
                create_model_provider(info, /*auth_manager*/ None)
            }
        }
    }

    /// An endpoint of the caller's own carries its sideband too, unless told otherwise.
    pub fn sideband_base_url(&self) -> Option<String> {
        match self {
            Resolved::Codex(_) => None,
            Resolved::ApiKey { base_url, .. } => Some(base_url.clone()),
        }
    }
}
