use crate::state::WindowMode;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

const COLLAPSED_SIZE: (u32, u32) = (248, 54);
const MINI_COLLAPSED_SIZE: (u32, u32) = (84, 44);
const COMPACT_SIZE: (u32, u32) = (384, 496);
const EXPANDED_SIZE: (u32, u32) = (896, 616);
const EDGE_MARGIN_LOGICAL: u32 = 8;
const SNAP_THRESHOLD_LOGICAL: u32 = 48;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SnapSide {
    Left,
    Right,
}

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
    docked: Option<SnapSide>,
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
            docked: None,
        }
    }

    fn snapped(rect: Rect, work: Rect, side: SnapSide) -> Self {
        match side {
            SnapSide::Left => Self {
                x: i64::from(work.x),
                top: rect.y,
                right: false,
                docked: Some(SnapSide::Left),
            },
            SnapSide::Right => Self {
                x: i64::from(work.x) + i64::from(work.width),
                top: rect.y,
                right: true,
                docked: Some(SnapSide::Right),
            },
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

fn mode_size(mode: WindowMode, mini_capsule: bool, scale: f64) -> (u32, u32) {
    let (width, height) = match mode {
        WindowMode::Collapsed if mini_capsule => MINI_COLLAPSED_SIZE,
        WindowMode::Collapsed => COLLAPSED_SIZE,
        WindowMode::Compact => COMPACT_SIZE,
        WindowMode::Expanded => EXPANDED_SIZE,
    };
    (scaled(width, scale), scaled(height, scale))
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

pub fn snap_rect_to_sides(rect: Rect, work: Rect, scale: f64) -> Option<(Rect, SnapSide)> {
    let threshold = i64::from(scaled(SNAP_THRESHOLD_LOGICAL, scale));
    let left_edge = i64::from(work.x);
    let right_edge = i64::from(work.x) + i64::from(work.width);
    let rect_left = i64::from(rect.x);
    let rect_right = rect_left + i64::from(rect.width);

    let dist_left = rect_left - left_edge;
    let dist_right = right_edge - rect_right;

    let side = match (dist_left <= threshold, dist_right <= threshold) {
        (true, true) => {
            if dist_left <= dist_right {
                SnapSide::Left
            } else {
                SnapSide::Right
            }
        }
        (true, false) => SnapSide::Left,
        (false, true) => SnapSide::Right,
        (false, false) => return None,
    };

    let snapped_x = match side {
        SnapSide::Left => clamp_axis(left_edge, work.x, work.width, rect.width, 0),
        SnapSide::Right => clamp_axis(
            right_edge - i64::from(rect.width),
            work.x,
            work.width,
            rect.width,
            0,
        ),
    };
    let snapped_y = clamp_axis(i64::from(rect.y), work.y, work.height, rect.height, 0);
    Some((
        Rect {
            x: snapped_x,
            y: snapped_y,
            width: rect.width,
            height: rect.height,
        },
        side,
    ))
}

impl Placement {
    fn at_startup(mode: WindowMode, work: Rect, mini_capsule: bool, scale: f64) -> (Self, Rect) {
        let right_centered = |mode| {
            let (width, height) = mode_size(mode, mini_capsule, scale);
            Rect {
                x: work
                    .x
                    .saturating_add_unsigned(work.width.saturating_sub(width)),
                y: work
                    .y
                    .saturating_add_unsigned(work.height.saturating_sub(height) / 2),
                width,
                height,
            }
        };
        let initial = right_centered(mode);
        let floating = if mode == WindowMode::Expanded {
            right_centered(WindowMode::Collapsed)
        } else {
            initial
        };
        let placement = Self {
            floating: Some(Anchor::snapped(floating, work, SnapSide::Right)),
            last_floating_rect: Some(floating),
        };
        (placement, initial)
    }

    pub fn record_snap(&mut self, mode: WindowMode, rect: Rect, work: Rect, side: SnapSide) {
        if mode != WindowMode::Expanded {
            self.floating = Some(Anchor::snapped(rect, work, side));
            self.last_floating_rect = Some(rect);
        }
    }

    pub fn observe_undocked(&mut self, mode: WindowMode, rect: Rect, work: Rect) {
        if mode != WindowMode::Expanded {
            self.floating = Some(Anchor::at(rect, work));
            self.last_floating_rect = Some(rect);
        }
    }

    fn transition(
        &mut self,
        previous: WindowMode,
        next: WindowMode,
        current: Rect,
        work: Rect,
        mini_capsule: bool,
        scale: f64,
    ) -> Rect {
        // Read the native position at transition time so native drags require no move-event bookkeeping.
        if self.floating.is_none()
            || (previous != WindowMode::Expanded && self.last_floating_rect != Some(current))
        {
            self.floating = Some(Anchor::at(current, work));
        }
        let (width, height) = mode_size(next, mini_capsule, scale);
        let margin = scaled(EDGE_MARGIN_LOGICAL, scale);
        let (x, y, axis_margin) = if next == WindowMode::Expanded {
            (
                i64::from(work.x) + (i64::from(work.width) - i64::from(width)) / 2,
                i64::from(work.y) + (i64::from(work.height) - i64::from(height)) / 2,
                margin,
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
                if anchor.docked.is_some() { 0 } else { margin },
            )
        };
        let rect = Rect {
            x: clamp_axis(x, work.x, work.width, width, axis_margin),
            y: clamp_axis(y, work.y, work.height, height, axis_margin),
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

fn monitor_work_area(window: &WebviewWindow) -> Result<(Rect, f64), String> {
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
    Ok((work, monitor.scale_factor()))
}

fn window_rect(window: &WebviewWindow) -> Result<Rect, String> {
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    let size = window.outer_size().map_err(|e| e.to_string())?;
    Ok(Rect {
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
    })
}

pub fn place_at_startup(
    window: &WebviewWindow,
    mode: WindowMode,
    mini_capsule: bool,
) -> Result<Placement, String> {
    let (work, scale) = monitor_work_area(window)?;
    let (placement, initial) = Placement::at_startup(mode, work, mini_capsule, scale);
    apply_rect(window, initial).map_err(|e| e.to_string())?;
    Ok(placement)
}

pub fn snap_to_sides(
    window: &WebviewWindow,
    placement: &mut Placement,
    mode: WindowMode,
) -> Result<Option<SnapSide>, String> {
    let (work, scale) = monitor_work_area(window)?;
    let current = window_rect(window)?;
    if let Some((snapped, side)) = snap_rect_to_sides(current, work, scale) {
        if snapped != current {
            window
                .set_position(PhysicalPosition::new(snapped.x, snapped.y))
                .map_err(|e| e.to_string())?;
        }
        placement.record_snap(mode, snapped, work, side);
        Ok(Some(side))
    } else {
        placement.observe_undocked(mode, current, work);
        Ok(None)
    }
}

pub fn is_mouse_button_down() -> bool {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
            GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON,
        };
        (GetAsyncKeyState(i32::from(VK_LBUTTON)) as u16 & 0x8000) != 0
            || (GetAsyncKeyState(i32::from(VK_RBUTTON)) as u16 & 0x8000) != 0
    }
    #[cfg(not(windows))]
    {
        false
    }
}

pub fn apply_mode(
    window: &WebviewWindow,
    placement: &mut Placement,
    previous: WindowMode,
    target: WindowMode,
    mini_capsule: bool,
    bring_to_front: bool,
) -> Result<Rect, String> {
    let (work, scale) = monitor_work_area(window)?;
    let original = window_rect(window)?;
    let dest = placement.transition(previous, target, original, work, mini_capsule, scale);
    let apply = || -> tauri::Result<()> {
        apply_rect(window, dest)?;
        if bring_to_front || target != WindowMode::Collapsed {
            window.show()?;
        }
        if bring_to_front {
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

pub fn apply_collapsed_size(
    window: &WebviewWindow,
    placement: &mut Placement,
    mini_capsule: bool,
) -> Result<Rect, String> {
    apply_mode(
        window,
        placement,
        WindowMode::Collapsed,
        WindowMode::Collapsed,
        mini_capsule,
        false,
    )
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
    fn startup_centers_each_saved_mode_on_the_right_of_the_work_area() {
        let area = rect(-1840, -120, 1760, 960);
        let pill = rect(-390, 326, 310, 68);
        for (mode, expected) in [
            (Collapsed, pill),
            (Compact, rect(-560, 50, 480, 620)),
            (Expanded, rect(-1200, -25, 1120, 770)),
        ] {
            let (mut placement, initial) = Placement::at_startup(mode, area, false, 1.25);
            assert_eq!(initial, expected);
            if mode == Expanded {
                assert_eq!(
                    placement.transition(mode, Collapsed, initial, area, false, 1.25),
                    pill
                );
            }
        }
        let small = rect(100, 50, 320, 240);
        assert_eq!(
            Placement::at_startup(Expanded, small, false, 1.0).1,
            rect(100, 50, 896, 616)
        );
    }

    #[test]
    fn both_corners_stay_anchored_and_native_drags_are_observed() {
        let area = rect(0, 32, 1920, 1048);
        let mut p = Placement::default();
        let left = rect(80, 75, 248, 54);
        let compact = p.transition(Collapsed, Compact, left, area, false, 1.0);
        assert_eq!(compact, rect(80, 75, 384, 496));
        let dragged = rect(1490, 300, 384, 496);
        assert_eq!(
            p.transition(Compact, Collapsed, dragged, area, false, 1.0),
            rect(1626, 300, 248, 54)
        );
    }

    #[test]
    fn expansion_center_and_restore_ignore_expanded_window_drags() {
        let area = rect(-1920, -200, 1920, 1040);
        let pill = rect(-358, -50, 248, 54);
        let mut p = Placement::default();
        let expanded = p.transition(Collapsed, Expanded, pill, area, false, 1.0);
        assert_eq!(expanded, rect(-1408, 12, 896, 616));
        let dragged = rect(-1800, -170, expanded.width, expanded.height);
        let compact = p.transition(Expanded, Compact, dragged, area, false, 1.0);
        assert_eq!(compact, rect(-494, -50, 384, 496));
        assert_eq!(
            p.transition(Compact, Collapsed, compact, area, false, 1.0),
            pill
        );
    }

    #[test]
    fn fractional_dpi_clamps_all_edges_inside_offset_work_area() {
        let area = rect(-1600, 60, 1600, 940);
        let mut p = Placement::default();
        let outside = rect(-190, 970, 310, 68);
        let compact = p.transition(Collapsed, Compact, outside, area, false, 1.25);
        assert_eq!(compact, rect(-490, 370, 480, 620));
        let outside = rect(-1800, 0, 480, 620);
        assert_eq!(
            p.transition(Compact, Collapsed, outside, area, false, 1.25),
            rect(-1590, 70, 310, 68)
        );
    }

    #[test]
    fn impossible_margins_and_oversized_modes_keep_fixed_size_and_reachable_origin() {
        assert_eq!(clamp_axis(900, 20, 252, 248, 8), 22);
        let area = rect(-300, 10, 320, 240);
        let target = Placement::default().transition(
            Collapsed,
            Expanded,
            rect(-280, 25, 248, 54),
            area,
            false,
            1.0,
        );
        assert_eq!(target, rect(-300, 10, 896, 616));
    }

    #[test]
    fn snapping_near_either_side_docks_cleanly_and_survives_mode_transitions() {
        let area = rect(0, 0, 1920, 1040);
        // Near left edge (32px <= 48px threshold) snaps to x = 0.
        let near_left = rect(32, 180, 248, 54);
        let (snapped_left, side_left) = snap_rect_to_sides(near_left, area, 1.0).unwrap();
        assert_eq!(side_left, SnapSide::Left);
        assert_eq!(snapped_left, rect(0, 180, 248, 54));

        // Near right edge (20px <= 48px threshold) snaps flush to right edge.
        let near_right = rect(1652, 240, 248, 54);
        let (snapped_right, side_right) = snap_rect_to_sides(near_right, area, 1.0).unwrap();
        assert_eq!(side_right, SnapSide::Right);
        assert_eq!(snapped_right, rect(1672, 240, 248, 54));

        // Center of screen does not snap.
        assert!(snap_rect_to_sides(rect(700, 200, 248, 54), area, 1.0).is_none());

        // Docked side stays flush across Collapsed -> Compact -> Expanded -> Collapsed.
        let mut p = Placement::default();
        p.record_snap(Collapsed, snapped_right, area, side_right);
        let compact = p.transition(Collapsed, Compact, snapped_right, area, false, 1.0);
        assert_eq!(compact, rect(1536, 240, 384, 496));
        let expanded = p.transition(Compact, Expanded, compact, area, false, 1.0);
        assert_eq!(expanded, rect(512, 212, 896, 616));
        let collapsed_again = p.transition(Expanded, Collapsed, expanded, area, false, 1.0);
        assert_eq!(collapsed_again, snapped_right);
    }

    #[test]
    fn mini_capsule_preserves_both_docked_edges_through_resize_and_transitions() {
        let area = rect(-100, 0, 1000, 800);
        let (_, startup) = Placement::at_startup(Collapsed, area, true, 1.5);
        assert_eq!(startup, rect(774, 367, 126, 66));
        for (x, side) in [(-85, SnapSide::Left), (803, SnapSide::Right)] {
            let (mini, snapped) = snap_rect_to_sides(rect(x, 80, 84, 44), area, 1.0).unwrap();
            assert_eq!(snapped, side);
            let mut p = Placement::default();
            p.record_snap(Collapsed, mini, area, side);
            let normal = p.transition(Collapsed, Collapsed, mini, area, false, 1.0);
            assert_eq!(normal.x, if side == SnapSide::Left { -100 } else { 652 });
            let compact = p.transition(Collapsed, Compact, normal, area, true, 1.0);
            let expanded = p.transition(Compact, Expanded, compact, area, true, 1.0);
            let compact = p.transition(Expanded, Compact, expanded, area, true, 1.0);
            assert_eq!(
                p.transition(Compact, Collapsed, compact, area, true, 1.0),
                mini
            );
        }
    }

    #[test]
    fn snapping_respects_hi_dpi_and_negative_secondary_monitors() {
        let secondary = rect(-1920, 0, 1920, 1040);
        // At 1.5x DPI, threshold is 72px; 60px from left edge snaps.
        let near = rect(-1860, -20, 372, 81);
        let (snapped, side) = snap_rect_to_sides(near, secondary, 1.5).unwrap();
        assert_eq!(side, SnapSide::Left);
        assert_eq!(snapped, rect(-1920, 0, 372, 81));
    }
}
