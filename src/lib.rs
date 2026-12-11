//! Code Map: pushes the settings to the minimap panel page, owns the
//! `hidden` / `lensVisible` `when` contexts the panel reports through, and
//! relays hover-lens payloads verbatim from the panel to the lens overlay.
//!
//! The wasm half stays (near) stateless: one instance serves every window,
//! so the panel re-reports its per-editor state on each `ready`.

use openidea_plugin::host::{self, setting_bool};
use openidea_plugin::views::{View, ViewEvent, Viewport, Views};
use openidea_plugin::{Context, Error, Event, EventKind, Invocation, Plugin, register_plugin};
use serde::Serialize;
use serde_json::Value;

pub const VIEW: &str = "code-map";
pub const OVERLAY_LENS: &str = "code-lens";
const CTX_HIDDEN: &str = "hidden";
const CTX_LENS_VISIBLE: &str = "lensVisible";

/// Normalized plugin configuration sent to the editor panel page.
/// `settings.schema.json` offers fixed-value dropdowns, but installs older
/// than the schema switch may still hold free numbers (or out-of-range ones),
/// so these clamps stay and must match the ones in `web-src/src/config.ts`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MapConfig {
    pub enabled: bool,
    pub pixels_per_row: u32,
    pub real_visual_rows: bool,
    pub large_file_limit: u32,
    pub large_file_mode: String,
    pub show_hover_lens: bool,
    pub hover_lens_lines: u32,
    pub hover_lens_anchor: String,
    pub hover_lens_width: u32,
    pub hover_lens_gap: u32,
}

impl Default for MapConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            pixels_per_row: 3,
            real_visual_rows: true,
            large_file_limit: 50_000,
            large_file_mode: "degrade".into(),
            show_hover_lens: true,
            hover_lens_lines: 9,
            hover_lens_anchor: "top-right".into(),
            hover_lens_width: 360,
            hover_lens_gap: 160,
        }
    }
}

fn setting_enum(key: &str, allowed: &[&str], default: &str) -> String {
    host::setting_string(key)
        .filter(|v| allowed.contains(&v.as_str()))
        .unwrap_or_else(|| default.to_owned())
}

fn setting_u32(key: &str, min: u32, max: u32, default: u32) -> u32 {
    let parsed = host::setting_number(key)
        .or_else(|| host::setting_string(key).and_then(|s| s.trim().parse::<f64>().ok()));
    match parsed {
        Some(v) if v.is_finite() => (v.round() as i64).clamp(i64::from(min), i64::from(max)) as u32,
        _ => default,
    }
}

impl MapConfig {
    /// Effective configuration: settings clamped onto the defaults.
    pub fn load() -> Self {
        let d = Self::default();
        Self {
            enabled: setting_bool("enabled").unwrap_or(d.enabled),
            pixels_per_row: setting_u32("pixelsPerRow", 2, 6, d.pixels_per_row),
            real_visual_rows: setting_bool("realVisualRows").unwrap_or(d.real_visual_rows),
            large_file_limit: setting_u32("largeFileLimit", 0, 500_000, d.large_file_limit),
            large_file_mode: setting_enum(
                "largeFileMode",
                &["degrade", "hide"],
                &d.large_file_mode,
            ),
            show_hover_lens: setting_bool("showHoverLens").unwrap_or(d.show_hover_lens),
            hover_lens_lines: setting_u32("hoverLensLines", 5, 21, d.hover_lens_lines),
            hover_lens_anchor: setting_enum(
                "hoverLensAnchor",
                &["top-right", "middle-right", "bottom-right"],
                &d.hover_lens_anchor,
            ),
            hover_lens_width: setting_u32("hoverLensWidth", 200, 640, d.hover_lens_width),
            hover_lens_gap: setting_u32("hoverLensGap", 0, 400, d.hover_lens_gap),
        }
    }
}

/// Broadcast the current config to every mounted panel frame.
fn push_config() {
    if let Ok(raw) = serde_json::to_string(&serde_json::json!({
        "op": "config",
        "config": MapConfig::load(),
    })) {
        let _ = host::post_view_message(VIEW, &raw);
    }
}

#[derive(Default)]
pub struct CodeMap;

impl Plugin for CodeMap {
    fn activate(&mut self, _ctx: &Context) -> Result<(), Error> {
        let _ = host::subscribe(EventKind::SettingsChanged);
        let _ = host::set_context(CTX_LENS_VISIBLE, false);
        let _ = host::set_context(CTX_HIDDEN, !MapConfig::load().enabled);
        push_config();
        Ok(())
    }

    fn run_command(&mut self, id: &str, _ctx: &Invocation, _arg: Option<&str>) -> Result<Option<String>, Error> {
        Err(Error::NotFound(format!("command {id}")))
    }

    fn handle_events(&mut self, events: &[Event], _ctx: &Invocation) {
        for event in events {
            if let Event::Other { kind, data: _ } = event
                && kind == "settings-changed"
            {
                let config = MapConfig::load();
                let _ = host::set_context(CTX_HIDDEN, !config.enabled);
                if !config.enabled || !config.show_hover_lens {
                    let _ = host::set_context(CTX_LENS_VISIBLE, false);
                }
                push_config();
            }
        }
    }
}

impl Views for CodeMap {
    fn render(
        &mut self,
        view: &str,
        _viewport: Option<Viewport>,
        _ctx: &Invocation,
    ) -> Result<View, Error> {
        match view {
            VIEW => Ok(View::message("Code Map renders inside its editor panel page.")),
            OVERLAY_LENS => Ok(View::message("Code Map hover lens renders inside its overlay page.")),
            _ => Err(Error::NotFound(view.into())),
        }
    }

    fn handle(&mut self, view: &str, event: ViewEvent, _ctx: &Invocation) -> Result<(), Error> {
        if view != VIEW && view != OVERLAY_LENS {
            return Err(Error::NotFound(view.into()));
        }
        let ViewEvent::Message(raw) = event else {
            return Ok(());
        };
        let Ok(payload) = serde_json::from_str::<Value>(&raw) else {
            return Ok(());
        };
        match payload.get("op").and_then(Value::as_str) {
            Some("ready") => push_config(),
            // The panel owns the size rules for its own editor; the last
            // report wins because split groups share one window-scoped context.
            Some("state") => {
                let hide = payload.get("hide").and_then(Value::as_bool).unwrap_or(false);
                let _ = host::set_context(CTX_HIDDEN, hide || !MapConfig::load().enabled);
            }
            Some("lens-show") if MapConfig::load().show_hover_lens => {
                let _ = host::set_context(CTX_LENS_VISIBLE, true);
                let _ = host::post_view_message(OVERLAY_LENS, &raw);
            }
            Some("lens-hide") => {
                let _ = host::set_context(CTX_LENS_VISIBLE, false);
            }
            _ => {}
        }
        Ok(())
    }
}

register_plugin!(CodeMap, views);

#[cfg(test)]
mod tests {
    use super::*;
    use openidea_plugin::mock::MockHost;

    fn install_host() -> MockHost {
        MockHost::install().with_capabilities(&["editor.read", "events"])
    }

    fn send(plugin: &mut CodeMap, host: &MockHost, msg: &str) {
        plugin
            .handle(VIEW, ViewEvent::Message(msg.into()), &host.invocation())
            .unwrap();
    }

    fn flag(host: &MockHost, key: &str) -> Option<bool> {
        host.context_keys().get(key).and_then(|v| match v {
            openidea_plugin::ContextValue::Flag(b) => Some(*b),
            _ => None,
        })
    }

    #[test]
    fn loads_defaults_and_clamps_out_of_range_settings() {
        let host = install_host();
        assert_eq!(MapConfig::load(), MapConfig::default());

        host.set_setting("pixelsPerRow", "\"9\"");
        host.set_setting("largeFileLimit", "9000000");
        host.set_setting("hoverLensLines", "1");
        host.set_setting("hoverLensAnchor", "\"left\"");
        host.set_setting("hoverLensWidth", "5000");
        host.set_setting("hoverLensGap", "80");
        host.set_setting("largeFileMode", "\"nah\"");
        host.set_setting("realVisualRows", "false");

        let cfg = MapConfig::load();
        assert_eq!(cfg.pixels_per_row, 6);
        assert_eq!(cfg.large_file_limit, 500_000);
        assert_eq!(cfg.hover_lens_lines, 5);
        assert_eq!(cfg.hover_lens_anchor, "top-right");
        assert_eq!(cfg.hover_lens_width, 640);
        assert_eq!(cfg.hover_lens_gap, 80);
        assert_eq!(cfg.large_file_mode, "degrade");
        assert!(!cfg.real_visual_rows);
    }

    #[test]
    fn activate_and_ready_push_config_and_seed_contexts() {
        let host = install_host();
        let mut plugin = CodeMap;
        plugin.activate(&host.context("sugar-is-everythong.code-map")).unwrap();

        assert_eq!(flag(&host, CTX_HIDDEN), Some(false));
        assert_eq!(flag(&host, CTX_LENS_VISIBLE), Some(false));
        let before = host.view_messages().len();
        assert!(before >= 1);
        let last: Value = serde_json::from_str(&host.view_messages().last().unwrap().1).unwrap();
        assert_eq!(last["op"], "config");
        assert_eq!(last["config"]["pixelsPerRow"], 3);

        send(&mut plugin, &host, r#"{"op":"ready"}"#);
        assert_eq!(host.view_messages().len(), before + 1);
    }

    #[test]
    fn disabled_setting_hides_panel_even_when_panel_reports_show() {
        let host = install_host();
        host.set_setting("enabled", "false");
        let mut plugin = CodeMap;
        plugin.activate(&host.context("sugar-is-everythong.code-map")).unwrap();
        assert_eq!(flag(&host, CTX_HIDDEN), Some(true));

        send(&mut plugin, &host, r#"{"op":"state","hide":false}"#);
        assert_eq!(flag(&host, CTX_HIDDEN), Some(true));

        send(&mut plugin, &host, r#"{"op":"state","hide":true}"#);
        assert_eq!(flag(&host, CTX_HIDDEN), Some(true));
    }

    #[test]
    fn state_report_sets_hidden_from_size_rules() {
        let host = install_host();
        let mut plugin = CodeMap;
        plugin.activate(&host.context("sugar-is-everythong.code-map")).unwrap();

        send(&mut plugin, &host, r#"{"op":"state","hide":true}"#);
        assert_eq!(flag(&host, CTX_HIDDEN), Some(true));
        send(&mut plugin, &host, r#"{"op":"state","hide":false}"#);
        assert_eq!(flag(&host, CTX_HIDDEN), Some(false));
    }

    #[test]
    fn lens_show_forwards_verbatim_and_lens_hide_clears_context() {
        let host = install_host();
        let mut plugin = CodeMap;
        plugin.activate(&host.context("sugar-is-everythong.code-map")).unwrap();

        let payload = r#"{"op":"lens-show","fileName":"lib.rs","focusLine":42,"anchor":"top-right","width":360,"gap":160,"items":[]}"#;
        send(&mut plugin, &host, payload);
        assert_eq!(flag(&host, CTX_LENS_VISIBLE), Some(true));
        assert!(
            host.view_messages()
                .iter()
                .any(|(view, msg)| view == OVERLAY_LENS && msg == payload)
        );

        send(&mut plugin, &host, r#"{"op":"lens-hide"}"#);
        assert_eq!(flag(&host, CTX_LENS_VISIBLE), Some(false));
    }

    #[test]
    fn lens_show_is_dropped_when_hover_lens_disabled() {
        let host = install_host();
        host.set_setting("showHoverLens", "false");
        let mut plugin = CodeMap;
        plugin.activate(&host.context("sugar-is-everythong.code-map")).unwrap();

        send(&mut plugin, &host, r#"{"op":"lens-show","items":[]}"#);
        assert_eq!(flag(&host, CTX_LENS_VISIBLE), Some(false));
        assert!(
            !host
                .view_messages()
                .iter()
                .any(|(view, _)| view == OVERLAY_LENS)
        );
    }

    #[test]
    fn settings_changed_republishes_config_and_contexts() {
        let host = install_host();
        let mut plugin = CodeMap;
        plugin.activate(&host.context("sugar-is-everythong.code-map")).unwrap();

        send(&mut plugin, &host, r#"{"op":"lens-show","items":[]}"#);
        assert_eq!(flag(&host, CTX_LENS_VISIBLE), Some(true));

        host.set_setting("enabled", "false");
        plugin.handle_events(
            &[Event::Other {
                kind: "settings-changed".into(),
                data: r#"["sugar-is-everythong.code-map.enabled"]"#.into(),
            }],
            &host.invocation(),
        );

        assert_eq!(flag(&host, CTX_HIDDEN), Some(true));
        assert_eq!(flag(&host, CTX_LENS_VISIBLE), Some(false));
        let last: Value = serde_json::from_str(&host.view_messages().last().unwrap().1).unwrap();
        assert_eq!(last["op"], "config");
        assert_eq!(last["config"]["enabled"], false);
    }
}
