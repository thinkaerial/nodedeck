use axum::{
    extract::{Form, FromRequest, Path, Query, State},
    http::{header, HeaderValue, Method, Request, StatusCode},
    response::{Html, IntoResponse, Response},
    routing::get,
    Router,
};
use serde::Deserialize;
use tower::ServiceExt;
use tower_http::services::ServeFile;

use super::sharing::{ShareAccessEntry, ShareRegistry};

#[derive(Deserialize)]
struct PasswordForm {
    password: Option<String>,
}

fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn password_page(wrong: bool) -> Response {
    let note = if wrong { "<p>Wrong password.</p>" } else { "" };
    (
        StatusCode::UNAUTHORIZED,
        Html(format!(
            "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>\
             <title>Password required</title><body style='font-family:system-ui;max-width:20rem;margin:4rem auto;padding:0 1rem'>\
             <h1>Password required</h1>{note}<form method=post><input type=password name=password autofocus required> \
             <button>Download</button></form>"
        )),
    )
        .into_response()
}

/// `attachment` with an ASCII fallback plus the RFC 5987 UTF-8 form.
fn disposition(file_name: &str) -> String {
    let ascii: String = file_name
        .chars()
        .map(|c| if (c.is_ascii_graphic() || c == ' ') && c != '"' && c != '\\' { c } else { '_' })
        .collect();
    let encoded: String = file_name
        .bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b"-._".contains(&b) {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect();
    format!("attachment; filename=\"{ascii}\"; filename*=UTF-8''{encoded}")
}

async fn serve_share(
    State(registry): State<ShareRegistry>,
    Path(token): Path<String>,
    Query(query): Query<PasswordForm>,
    request: Request<axum::body::Body>,
) -> Response {
    let (parts, body) = request.into_parts();
    let supplied = if parts.method == Method::POST {
        let body = Request::from_parts(parts.clone(), body);
        match Form::<PasswordForm>::from_request(body, &()).await {
            Ok(Form(form)) => form.password,
            Err(_) => None,
        }
    } else {
        query.password
    };

    // The download is counted while the lock is held, so concurrent requests
    // cannot slip past the limit; it is given back if serving fails.
    let (path, file_name) = {
        let mut guard = registry.lock().await;
        let Some(record) = guard.get_mut(&token) else {
            return (StatusCode::NOT_FOUND, "share not found").into_response();
        };
        if record.revoked {
            return (StatusCode::GONE, "share revoked").into_response();
        }
        if record.expires_at.is_some_and(|at| now() > at) {
            return (StatusCode::GONE, "share expired").into_response();
        }
        if record.download_limit.is_some_and(|limit| record.download_count >= limit) {
            return (StatusCode::GONE, "download limit reached").into_response();
        }
        if let Some(hash) = &record.password_hash {
            if !supplied.as_deref().is_some_and(|p| super::auth::hash_matches(hash, p)) {
                return password_page(supplied.is_some());
            }
        }
        record.download_count += 1;
        record.access_log.push(ShareAccessEntry { at: now() });
        let found = (record.source_path.clone(), record.file_name.clone());
        guard.save();
        found
    };

    // ServeFile only answers GET/HEAD; a password POST is served as a GET.
    let mut get = Request::from_parts(parts, axum::body::Body::empty());
    if get.method() == Method::POST {
        *get.method_mut() = Method::GET;
        get.headers_mut().remove(header::CONTENT_TYPE);
        get.headers_mut().remove(header::CONTENT_LENGTH);
    }

    let mut response = match ServeFile::new(&path).oneshot(get).await {
        Ok(res) => res.into_response(),
        Err(_) => (StatusCode::INTERNAL_SERVER_ERROR, "read error").into_response(),
    };

    if response.status().is_success() {
        if let Ok(value) = HeaderValue::from_str(&disposition(&file_name)) {
            response.headers_mut().insert(header::CONTENT_DISPOSITION, value);
        }
    } else {
        let mut guard = registry.lock().await;
        if let Some(record) = guard.get_mut(&token) {
            record.download_count = record.download_count.saturating_sub(1);
            record.access_log.pop();
        }
        guard.save();
    }

    response
}

pub async fn run(registry: ShareRegistry, port: u16) {
    let app = Router::new()
        .route("/s/:token", get(serve_share).post(serve_share))
        .with_state(registry);

    let listener = match tokio::net::TcpListener::bind(("0.0.0.0", port)).await {
        Ok(l) => l,
        Err(e) => {
            log::error!("share server failed to bind port {port}: {e}");
            return;
        }
    };
    log::info!("share server listening on 0.0.0.0:{port}");
    if let Err(e) = axum::serve(listener, app).await {
        log::error!("share server error: {e}");
    }
}
