use super::{ArchiveDiff, DiffLine, DiffLineKind};
use std::collections::HashSet;

// Hirschberg's LCS reconstruction keeps memory linear. Compare complete lines
// including terminators so changes to CRLF and the final newline are visible.
fn lengths<'a>(a: impl Iterator<Item = &'a str>, b: &[&str], reverse: bool) -> Vec<usize> {
    let mut row = vec![0; b.len() + 1];
    for x in a {
        let mut diagonal = 0;
        for j in 0..b.len() {
            let previous = row[j + 1];
            let y = b[if reverse { b.len() - 1 - j } else { j }];
            row[j + 1] = if x == y {
                diagonal + 1
            } else {
                previous.max(row[j])
            };
            diagonal = previous;
        }
    }
    row
}

fn matches(a: &[&str], b: &[&str], mut i: usize, mut j: usize, out: &mut Vec<(usize, usize)>) {
    let prefix = a.iter().zip(b).take_while(|(x, y)| x == y).count();
    out.extend((0..prefix).map(|n| (i + n, j + n)));
    i += prefix;
    j += prefix;
    let (a, b) = (&a[prefix..], &b[prefix..]);
    let suffix = a
        .iter()
        .rev()
        .zip(b.iter().rev())
        .take_while(|(x, y)| x == y)
        .count();
    let (a, b) = (&a[..a.len() - suffix], &b[..b.len() - suffix]);
    if a.len() == 1 {
        if let Some(n) = b.iter().position(|y| *y == a[0]) {
            out.push((i, j + n));
        }
    } else if a.len() > 1 && !b.is_empty() {
        let mid = a.len() / 2;
        let split = {
            let left = lengths(a[..mid].iter().copied(), b, false);
            let right = lengths(a[mid..].iter().rev().copied(), b, true);
            (0..=b.len())
                .max_by_key(|&n| left[n] + right[b.len() - n])
                .unwrap()
        };
        matches(&a[..mid], &b[..split], i, j, out);
        matches(&a[mid..], &b[split..], i + mid, j + split, out);
    }
    out.extend((0..suffix).map(|n| (i + a.len() + n, j + b.len() + n)));
}

// Lines absent from the other version cannot belong to an LCS. Filtering them
// first also makes complete rewrites linear instead of quadratic.
fn common_lines(a: &[&str], b: &[&str]) -> Vec<(usize, usize)> {
    let candidates = |lines: &[&str], other: &[&str]| {
        let known: HashSet<_> = other.iter().copied().collect();
        lines
            .iter()
            .enumerate()
            .filter_map(|(i, line)| known.contains(line).then_some(i))
            .collect::<Vec<_>>()
    };
    let old = candidates(a, b);
    let new = candidates(b, a);
    let left: Vec<_> = old.iter().map(|&i| a[i]).collect();
    let right: Vec<_> = new.iter().map(|&i| b[i]).collect();
    let mut pairs = Vec::new();
    matches(&left, &right, 0, 0, &mut pairs);
    for (i, j) in &mut pairs {
        *i = old[*i];
        *j = new[*j];
    }
    pairs
}

pub(super) fn counts(old: &str, new: &str) -> (u32, u32) {
    let a: Vec<_> = old.split_inclusive('\n').collect();
    let b: Vec<_> = new.split_inclusive('\n').collect();
    let common = common_lines(&a, &b).len();
    ((b.len() - common) as u32, (a.len() - common) as u32)
}

pub(super) fn between(
    old: &str,
    new: &str,
    from_hash: Option<String>,
    to_hash: String,
) -> ArchiveDiff {
    let a: Vec<_> = old.split_inclusive('\n').collect();
    let b: Vec<_> = new.split_inclusive('\n').collect();
    let mut common = common_lines(&a, &b);
    let additions = (b.len() - common.len()) as u32;
    let deletions = (a.len() - common.len()) as u32;
    let mut lines = Vec::new();
    let mut push = |kind, text: &str, old: Option<usize>, new: Option<usize>| {
        let text = text
            .strip_suffix("\r\n")
            .or_else(|| text.strip_suffix('\n'))
            .unwrap_or(text);
        lines.push(DiffLine {
            kind,
            text: text.into(),
            old_line: old.map(|n| n as u32 + 1),
            new_line: new.map(|n| n as u32 + 1),
        });
    };
    let (mut i, mut j) = (0, 0);
    common.push((a.len(), b.len()));
    for (x, y) in common {
        while i < x {
            push(DiffLineKind::Removed, a[i], Some(i), None);
            i += 1;
        }
        while j < y {
            push(DiffLineKind::Added, b[j], None, Some(j));
            j += 1;
        }
        if i < a.len() {
            push(DiffLineKind::Context, a[i], Some(i), Some(j));
            i += 1;
            j += 1;
        }
    }
    ArchiveDiff {
        from_hash,
        to_hash,
        additions,
        deletions,
        lines,
    }
}
