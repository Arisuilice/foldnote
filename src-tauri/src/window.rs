use crate::state::WindowMode;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rect {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Anchor {
    x: i64,
    top: i32,
    right: bool,
}

impl Anchor {
    fn at(rect: Rect, work: Rect) -> Self {
        let left = i64::from(rect.x);
        let right =
            2 * left + i64::from(rect.width) >= 2 * i64::from(work.x) + i64::from(work.width);
        Self {
            x: if right {
                left + i64::from(rect.width)
            } else {
                left
            },
            top: rect.y,
            right,
        }
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Placement {
    floating: Option<Anchor>,
    last_floating_rect: Option<Rect>,
}

fn scaled(logical: u32, scale: f64) -> u32 {
    (f64::from(logical) * scale).round() as u32
}

fn clamp_axis(wanted: i64, origin: i32, span: u32, size: u32, margin: u32) -> i32 {
    let start = i64::from(origin);
    let free = i64::from(span.saturating_sub(size));
    // If a fixed-size card cannot fit both margins, keep its leading edge accessible.
    let inset = i64::from(margin).min(free / 2);
    wanted
        .clamp(start + inset, start + free - inset)
        .clamp(i32::MIN.into(), i32::MAX.into()) as i32
}

impl Placement {
    fn transition(
        &mut self,
        previous: WindowMode,
        next: WindowMode,
        current: Rect,
        work: Rect,
        scale: f64,
    ) -> Rect {
        // Read the native position at transition time so native drags require no move-event bookkeeping.
        if self.floating.is_none()
            || (previous != WindowMode::Expanded && self.last_floating_rect != Some(current))
        {
            self.floating = Some(Anchor::at(current, work));
        }
        let (w, h) = match next {
            WindowMode::Collapsed => (220, 54),
            WindowMode::Compact => (384, 496),
            WindowMode::Expanded => (896, 616),
        };
        let (width, height) = (scaled(w, scale), scaled(h, scale));
        let (x, y) = if next == WindowMode::Expanded {
            (
                i64::from(work.x) + (i64::from(work.width) - i64::from(width)) / 2,
                i64::from(work.y) + (i64::from(work.height) - i64::from(height)) / 2,
            )
        } else {
            let anchor = self.floating.expect("floating anchor initialized above");
            (
                if anchor.right {
                    anchor.x - i64::from(width)
                } else {
                    anchor.x
                },
                i64::from(anchor.top),
            )
        };
        let margin = scaled(8, scale);
        let rect = Rect {
            x: clamp_axis(x, work.x, work.width, width, margin),
            y: clamp_axis(y, work.y, work.height, height, margin),
            width,
            height,
        };
        if next != WindowMode::Expanded {
            self.last_floating_rect = Some(rect);
        }
        rect
    }
}

pub fn main_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window("main")
        .ok_or_else(|| "Main window is unavailable".into())
}

pub fn apply_rect(window: &WebviewWindow, rect: Rect) -> tauri::Result<()> {
    window.set_size(PhysicalSize::new(rect.width, rect.height))?;
    window.set_position(PhysicalPosition::new(rect.x, rect.y))
}

pub fn apply_mode(
    window: &WebviewWindow,
    placement: &mut Placement,
    previous: WindowMode,
    target: WindowMode,
    bring_to_front: bool,
) -> Result<Rect, String> {
    let monitor = match window.current_monitor() {
        Ok(Some(current)) => current,
        _ => window
            .primary_monitor()
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "No monitor available".to_string())?,
    };
    let work = monitor.work_area();
    let work = Rect {
        x: work.position.x,
        y: work.position.y,
        width: work.size.width,
        height: work.size.height,
    };
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    let size = window.outer_size().map_err(|e| e.to_string())?;
    let original = Rect {
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
    };
    let dest = placement.transition(previous, target, original, work, monitor.scale_factor());
    let apply = || -> tauri::Result<()> {
        apply_rect(window, dest)?;
        if bring_to_front || target != WindowMode::Collapsed {
            window.show()?;
            window.set_focus()?;
        }
        Ok(())
    };
    if let Err(e) = apply() {
        apply_rect(window, original)
            .map_err(|rollback| format!("{e}; restoring window: {rollback}"))?;
        return Err(e.to_string());
    }
    Ok(original)
}

#[cfg(test)]
mod tests {
    use super::*;
    use WindowMode::*;

    fn rect(x: i32, y: i32, width: u32, height: u32) -> Rect {
        Rect {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn both_corners_stay_anchored_and_native_drags_are_observed() {
        let area = rect(0, 32, 1920, 1048);
        let mut p = Placement::default();
        let left = rect(80, 75, 220, 54);
        let compact = p.transition(Collapsed, Compact, left, area, 1.0);
        assert_eq!(compact, rect(80, 75, 384, 496));
        let dragged = rect(1490, 300, 384, 496);
        assert_eq!(
            p.transition(Compact, Collapsed, dragged, area, 1.0),
            rect(1654, 300, 220, 54)
        );
    }

    #[test]
    fn expansion_center_and_restore_ignore_expanded_window_drags() {
        let area = rect(-1920, -200, 1920, 1040);
        let pill = rect(-330, -50, 220, 54);
        let mut p = Placement::default();
        let expanded = p.transition(Collapsed, Expanded, pill, area, 1.0);
        assert_eq!(expanded, rect(-1408, 12, 896, 616));
        let dragged = rect(-1800, -170, expanded.width, expanded.height);
        let compact = p.transition(Expanded, Compact, dragged, area, 1.0);
        assert_eq!(compact, rect(-494, -50, 384, 496));
        assert_eq!(p.transition(Compact, Collapsed, compact, area, 1.0), pill);
    }

    #[test]
    fn fractional_dpi_clamps_all_edges_inside_offset_work_area() {
        let area = rect(-1600, 60, 1600, 940);
        let mut p = Placement::default();
        let outside = rect(-190, 970, 275, 68);
        let compact = p.transition(Collapsed, Compact, outside, area, 1.25);
        assert_eq!(compact, rect(-490, 370, 480, 620));
        let outside = rect(-1800, 0, 480, 620);
        assert_eq!(
            p.transition(Compact, Collapsed, outside, area, 1.25),
            rect(-1590, 70, 275, 68)
        );
    }

    #[test]
    fn impossible_margins_and_oversized_modes_keep_fixed_size_and_reachable_origin() {
        assert_eq!(clamp_axis(900, 20, 224, 220, 8), 22);
        let area = rect(-300, 10, 320, 240);
        let target = Placement::default().transition(
            Collapsed,
            Expanded,
            rect(-280, 25, 220, 54),
            area,
            1.0,
        );
        assert_eq!(target, rect(-300, 10, 896, 616));
    }
}
