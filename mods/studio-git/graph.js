import { div, svg, PathBuilder } from "gpui-kit";
import { h_flex } from "gpui-base";

// The Log view's commit graph: lanes, commit dots, branch and merge curves,
// and branch/tag labels, from `git log --all --date-order`.

export const ROW_H = 26, LANE_W = 14;
const FIELD = "\x1f", RECORD = "\x1e";

export const LOG_ARGS = ["--no-optional-locks", "log", "--all", "--date-order", "-n", "400",
  `--format=%H${FIELD}%P${FIELD}%an${FIELD}%ar${FIELD}%s${FIELD}%D${RECORD}`];

// Commits newest first: { hash, parents, author, when, subject, refs }.
export function parseLog(stdout, remotes) {
  const out = [];
  for (const rec of stdout.split(RECORD)) {
    const f = rec.replace(/^\n/, "").split(FIELD);
    if (f.length < 6 || !f[0]) continue;
    out.push({ hash: f[0], parents: f[1] ? f[1].split(" ") : [], author: f[2], when: f[3], subject: f[4], refs: parseRefs(f[5], remotes) });
  }
  return out;
}

// "HEAD -> main, origin/main, tag: v1" -> labels with a kind.
function parseRefs(text, remotes) {
  const refs = [];
  for (const raw of (text ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
    if (raw === "HEAD" || raw.endsWith("/HEAD")) continue;
    if (raw.startsWith("HEAD -> ")) refs.push({ kind: "local", name: raw.slice(8), current: true });
    else if (raw.startsWith("tag: ")) refs.push({ kind: "tag", name: raw.slice(5) });
    else if (remotes.some((r) => raw.startsWith(`${r}/`))) refs.push({ kind: "remote", name: raw });
    else refs.push({ kind: "local", name: raw });
  }
  return refs;
}

// Lanes for each row. Each row knows its dot's column, the lanes coming in
// from above and going on below (with a color each), and the curves it draws.
export function layoutGraph(commits) {
  let lanes = [], colors = [], next = 0;
  const rows = [];
  for (const c of commits) {
    let col = lanes.indexOf(c.hash);
    const expected = col >= 0;
    if (col < 0) {
      col = lanes.indexOf(null);
      if (col < 0) col = lanes.length;
      lanes[col] = c.hash;
      colors[col] = next++;
    }
    const before = lanes.slice(), beforeColors = colors.slice();
    const color = colors[col];
    // Other lanes waiting for this commit end here (branches merging back in).
    const joins = [];
    for (let i = 0; i < lanes.length; i++) {
      if (i !== col && lanes[i] === c.hash) { joins.push({ from: i, color: colors[i] }); lanes[i] = null; }
    }
    // First parent continues this lane; the others take an existing lane or a new one.
    const forks = [];
    if (c.parents.length) {
      lanes[col] = c.parents[0];
      for (const p of c.parents.slice(1)) {
        let j = lanes.indexOf(p);
        if (j < 0) {
          j = lanes.indexOf(null);
          if (j < 0) j = lanes.length;
          lanes[j] = p;
          colors[j] = next++;
        }
        forks.push({ to: j, color: colors[j] });
      }
    } else {
      lanes[col] = null;
    }
    while (lanes.length && lanes[lanes.length - 1] === null) { lanes.pop(); colors.pop(); }
    rows.push({
      commit: c, col, color,
      top: expected,
      bottom: c.parents.length > 0,
      merge: c.parents.length > 1,
      through: before.map((h, i) => (h && i !== col && h !== c.hash ? { lane: i, color: beforeColors[i] } : null)).filter(Boolean),
      joins, forks,
      width: Math.max(before.length, lanes.length, col + 1),
    });
  }
  return rows;
}

const x = (lane) => lane * LANE_W + LANE_W / 2;

// The graph cell of one row, drawn with native paths.
export function graphCell(row, palette, maxLanes, rowBg) {
  const H = ROW_H, mid = H / 2, r = 6;
  const tint = (i) => palette[i % palette.length];
  const paths = [];
  const line = (x1, y1, x2, y2, color) => paths.push([PathBuilder.stroke(1.6).move_to(x1, y1).line_to(x2, y2).build(), color]);
  // A rounded elbow: along the row's middle, then down (or up) into a lane.
  const elbow = (fromX, toX, down, color) => {
    const dir = toX > fromX ? 1 : -1, rr = Math.min(r, Math.abs(toX - fromX));
    const b = PathBuilder.stroke(1.6);
    if (down) b.move_to(fromX, mid).line_to(toX - dir * rr, mid).curve_to(toX, mid + rr, toX, mid).line_to(toX, H);
    else b.move_to(toX, 0).line_to(toX, mid - rr).curve_to(toX - dir * rr, mid, toX, mid).line_to(fromX, mid);
    paths.push([b.build(), color]);
  };
  for (const t of row.through) line(x(t.lane), 0, x(t.lane), H, tint(t.color));
  if (row.top) line(x(row.col), 0, x(row.col), mid, tint(row.color));
  if (row.bottom) line(x(row.col), mid, x(row.col), H, tint(row.color));
  for (const j of row.joins) elbow(x(row.col), x(j.from), false, tint(j.color));
  for (const f of row.forks) elbow(x(row.col), x(f.to), true, tint(f.color));
  const width = Math.max(1, maxLanes) * LANE_W + 4;
  const dot = tint(row.color);
  return div().w(width).h(H).flex_none().relative()
    .children(paths.map(([p, color]) => window.paint_path(p, color).absolute().top(0).left(0).size_full()))
    // Merge commits are rings, others solid dots.
    .child(div().absolute().top(mid - 5).left(x(row.col) - 5).size(10).rounded(5).bg(row.merge ? rowBg : dot).border_2().border_color(dot));
}

// Branch, remote and tag labels.
export function refLabels(refs, D, alpha, icon) {
  return refs.slice(0, 4).map((ref, i) => {
    const color = ref.kind === "tag" ? D.yellow : ref.kind === "remote" ? D.cyan : D.green;
    return h_flex().id(`ref-${i}-${ref.name}`).h(18).px(5).gap(4).flex_none().items_center().rounded(4).text_size(10.5)
      .border_1().border_color(alpha(color, "99")).text_color(color).bg(alpha(color, "14"))
      .when(ref.kind === "remote", (el) => el.border_dashed())
      .when(Boolean(ref.current), (el) => el.child(svg(icon("check")).size(10)))
      .child(svg(icon(ref.kind === "tag" ? "tag" : ref.kind === "remote" ? "globe" : "git-branch")).size(10))
      .child(div().max_w(170).truncate().child(ref.name));
  });
}
