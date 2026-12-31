(() => {
  const LEVEL_TOP = ["#21262d", "#196c2e", "#2ea043", "#3fb950", "#56d364"];
  const LEVEL_LEFT = ["#161b22", "#0e4429", "#238636", "#2ea043", "#3fb950"];
  const LEVEL_RIGHT = ["#0d1117", "#0b3d24", "#196c2e", "#238636", "#2ea043"];

  const DEFAULTS = {
    yaw: -0.62,
    pitch: 0.5,
    zoom: 1,
    logScale: false,
    flatten: false,
  };

  const canvas = document.getElementById("city");
  const ctx = canvas.getContext("2d");
  const stage = document.getElementById("stage");
  const tooltip = document.getElementById("tooltip");
  const logBtn = document.getElementById("log-scale");
  const flattenBtn = document.getElementById("flatten");
  const resetBtn = document.getElementById("reset");

  const state = { ...DEFAULTS };
  let data = null;
  let weeks = [];
  let maxCount = 1;
  let cubes = [];
  let hover = null;
  let drag = null;
  let anim = 1;
  let animTarget = 1;
  let raf = 0;

  function $(id) {
    return document.getElementById(id);
  }

  function formatDay(iso) {
    const d = new Date(`${iso}T00:00:00Z`);
    return d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  }

  function formatLong(iso) {
    const d = new Date(`${iso}T00:00:00Z`);
    return d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    });
  }

  function formatRange(from, to) {
    return `${formatLong(from)} – ${formatLong(to)}`;
  }

  function sundayOf(iso) {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 7) % 7));
    return d.toISOString().slice(0, 10);
  }

  function addDays(iso, n) {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  function computeStats(days) {
    const total = days.reduce((sum, day) => sum + day.count, 0);
    const best = days.reduce((a, b) => (b.count > a.count ? b : a), days[0]);
    const weekStart = sundayOf(days[days.length - 1].date);
    const weekDays = days.filter((d) => d.date >= weekStart);
    const weekTotal = weekDays.reduce((sum, day) => sum + day.count, 0);

    let longest = 0;
    let longestStart = null;
    let longestEnd = null;
    let run = 0;
    let runStart = null;
    for (const day of days) {
      if (day.count > 0) {
        if (run === 0) runStart = day.date;
        run += 1;
        if (run > longest) {
          longest = run;
          longestStart = runStart;
          longestEnd = day.date;
        }
      } else {
        run = 0;
      }
    }

    let current = 0;
    let currentStart = null;
    let currentEnd = null;
    let idx = days.length - 1;
    if (days[idx].count === 0) idx -= 1;
    if (idx >= 0 && days[idx].count > 0) {
      currentEnd = days[idx].date;
      while (idx >= 0 && days[idx].count > 0) {
        currentStart = days[idx].date;
        current += 1;
        idx -= 1;
      }
    }

    return {
      total,
      avg: total / days.length,
      best,
      weekTotal,
      weekStart,
      weekEnd: days[days.length - 1].date,
      longest,
      longestStart,
      longestEnd,
      current,
      currentStart,
      currentEnd,
    };
  }

  function groupWeeks(days) {
    const grouped = [];
    let current = [];
    for (const day of days) {
      if (day.weekday === 0 && current.length) {
        grouped.push(current);
        current = [];
      }
      current.push(day);
    }
    if (current.length) grouped.push(current);
    return grouped;
  }

  function heightFor(count) {
    if (count <= 0) return 0.16;
    const raw = state.logScale ? Math.log1p(count) : count;
    const max = state.logScale ? Math.log1p(maxCount) : maxCount;
    return 0.55 + (raw / max) * 7.4;
  }

  function dirty() {
    const changed =
      state.logScale !== DEFAULTS.logScale ||
      state.flatten !== DEFAULTS.flatten ||
      Math.abs(state.yaw - DEFAULTS.yaw) > 0.001 ||
      Math.abs(state.zoom - DEFAULTS.zoom) > 0.001;
    resetBtn.disabled = !changed;
    logBtn.setAttribute("aria-pressed", String(state.logScale));
    flattenBtn.setAttribute("aria-pressed", String(state.flatten));
  }

  function resize() {
    const rect = stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }

  function project(x, y, z, origin) {
    const yaw = state.yaw;
    const pitch = state.pitch;
    const cx = x - origin.cx;
    const cy = y - origin.cy;
    const rx = cx * Math.cos(yaw) - cy * Math.sin(yaw);
    const ry = cx * Math.sin(yaw) + cy * Math.cos(yaw);
    const isoX = (rx - ry) * origin.tile;
    const isoY = (rx + ry) * origin.tile * pitch - z * origin.tile * 1.15;
    return {
      x: origin.ox + isoX,
      y: origin.oy + isoY,
    };
  }

  function shade(count, level) {
    if (count <= 0) return { top: LEVEL_TOP[0], left: LEVEL_LEFT[0], right: LEVEL_RIGHT[0] };
    const lv = Math.max(1, Math.min(4, level || 1));
    return { top: LEVEL_TOP[lv], left: LEVEL_LEFT[lv], right: LEVEL_RIGHT[lv] };
  }

  function drawCube(cube, origin) {
    const s = 0.42;
    const x = cube.x;
    const y = cube.y;
    const h = cube.h * anim;
    const p = (dx, dy, dz) => project(x + dx, y + dy, dz, origin);
    const top = [p(-s, -s, h), p(s, -s, h), p(s, s, h), p(-s, s, h)];
    const left = [p(-s, s, 0), p(s, s, 0), p(s, s, h), p(-s, s, h)];
    const right = [p(s, -s, 0), p(s, s, 0), p(s, s, h), p(s, -s, h)];
    const colors = shade(cube.count, cube.level);

    const face = (pts, fill) => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };

    face(left, colors.left);
    face(right, colors.right);
    face(top, hover === cube ? "#7ee787" : colors.top);

    cube.hit = top;
    cube.depth = cube.rx + cube.ry;
  }

  function pointInPoly(px, py, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
      const xi = pts[i].x;
      const yi = pts[i].y;
      const xj = pts[j].x;
      const yj = pts[j].y;
      const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function layoutOrigin() {
    const rect = stage.getBoundingClientRect();
    const origin = {
      cx: (weeks.length - 1) / 2,
      cy: 3,
      tile: 10,
      ox: 0,
      oy: 0,
    };
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const consider = (x, y, z) => {
      const p = project(x, y, z, origin);
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    };
    weeks.forEach((week, x) => {
      week.forEach((day) => {
        const y = day.weekday;
        const h = heightFor(day.count);
        consider(x - 0.5, y - 0.5, 0);
        consider(x + 0.5, y + 0.5, 0);
        consider(x - 0.5, y + 0.5, h);
        consider(x + 0.5, y - 0.5, h);
      });
    });
    const padX = 36;
    const padY = 28;
    const fit = Math.min(
      (rect.width - padX * 2) / Math.max(1, maxX - minX),
      (rect.height - padY * 2) / Math.max(1, maxY - minY),
    );
    origin.tile *= fit * state.zoom;
    const midX = ((minX + maxX) / 2) * fit * state.zoom;
    const midY = ((minY + maxY) / 2) * fit * state.zoom;
    origin.ox = rect.width / 2 - midX;
    origin.oy = rect.height / 2 - midY + 8;
    return origin;
  }

  function rebuildCubes() {
    cubes = [];
    weeks.forEach((week, x) => {
      week.forEach((day) => {
        const y = day.weekday;
        const yaw = state.yaw;
        const cx = x - (weeks.length - 1) / 2;
        const cy = y - 3;
        const rx = cx * Math.cos(yaw) - cy * Math.sin(yaw);
        const ry = cx * Math.sin(yaw) + cy * Math.cos(yaw);
        cubes.push({
          x,
          y,
          rx,
          ry,
          h: heightFor(day.count),
          count: day.count,
          level: day.level,
          date: day.date,
        });
      });
    });
  }

  function draw() {
    if (!data) return;
    const rect = stage.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width, rect.height);
    rebuildCubes();
    const origin = layoutOrigin();
    cubes.sort((a, b) => a.depth - b.depth || a.h - b.h);
    for (const cube of cubes) drawCube(cube, origin);
  }

  function tick() {
    const delta = animTarget - anim;
    if (Math.abs(delta) > 0.01) {
      anim += delta * 0.18;
      draw();
      raf = requestAnimationFrame(tick);
    } else {
      anim = animTarget;
      draw();
      raf = 0;
    }
  }

  function animateTo(target) {
    animTarget = target;
    if (!raf) raf = requestAnimationFrame(tick);
  }

  function renderHeatmap() {
    const heatmap = $("heatmap");
    const months = $("months");
    heatmap.innerHTML = "";
    months.innerHTML = "";
    const compact = window.matchMedia("(max-width: 760px)").matches;
    // Match heatmap cell width so month labels stay over the correct weeks.
    months.style.gridTemplateColumns = `repeat(${weeks.length}, ${compact ? 8 : 10}px)`;

    let lastMonth = "";
    weeks.forEach((week, i) => {
      const label = document.createElement("span");
      const month = new Date(`${week[0].date}T00:00:00Z`).toLocaleString("en-US", {
        month: "short",
        timeZone: "UTC",
      });
      if (month !== lastMonth && week[0].date.slice(8) <= "07") {
        label.textContent = month;
        lastMonth = month;
      }
      months.appendChild(label);

      for (let weekday = 0; weekday < 7; weekday += 1) {
        const day = week.find((d) => d.weekday === weekday);
        const cell = document.createElement("i");
        if (day) {
          cell.dataset.level = String(day.level);
          cell.title = `${day.count} contribution${day.count === 1 ? "" : "s"} on ${formatLong(day.date)}`;
        } else {
          cell.dataset.level = "0";
          cell.style.visibility = "hidden";
        }
        heatmap.appendChild(cell);
      }
    });
  }

  function renderStats(stats) {
    $("total-heading").textContent = stats.total.toLocaleString("en-US");
    $("range-label").textContent = `${formatLong(data.from)} – ${formatLong(data.to)}`;
    $("stat-total").textContent = stats.total.toLocaleString("en-US");
    $("stat-avg").textContent = `${stats.avg.toFixed(2)} per day`;
    $("stat-week").textContent = String(stats.weekTotal);
    $("stat-week-range").textContent = `${formatDay(stats.weekStart)} – ${formatDay(stats.weekEnd)}`;
    $("stat-best").textContent = String(stats.best.count);
    $("stat-best-date").textContent = formatDay(stats.best.date);
    $("stat-longest").textContent = `${stats.longest} days`;
    $("stat-longest-range").textContent = `${formatDay(stats.longestStart)} – ${formatDay(stats.longestEnd)}, ${stats.longestEnd.slice(0, 4)}`;
    $("stat-current").textContent = `${stats.current} days`;
    $("stat-current-range").textContent = stats.current
      ? `${formatDay(stats.currentStart)} – ${formatDay(stats.currentEnd)}, ${stats.currentEnd.slice(0, 4)}`
      : "No active streak";
  }

  function hitTest(mx, my) {
    for (let i = cubes.length - 1; i >= 0; i -= 1) {
      if (cubes[i].hit && pointInPoly(mx, my, cubes[i].hit)) return cubes[i];
    }
    return null;
  }

  function showTooltip(cube, mx, my) {
    if (!cube) {
      tooltip.hidden = true;
      return;
    }
    const noun = cube.count === 1 ? "contribution" : "contributions";
    tooltip.hidden = false;
    tooltip.textContent = `${cube.count} ${noun} on ${formatLong(cube.date)}`;
    tooltip.style.left = `${Math.min(mx + 12, stage.clientWidth - 180)}px`;
    tooltip.style.top = `${Math.max(8, my - 28)}px`;
  }

  stage.addEventListener("pointerdown", (event) => {
    stage.setPointerCapture(event.pointerId);
    drag = { x: event.clientX, yaw: state.yaw };
    stage.classList.add("dragging");
  });

  stage.addEventListener("pointermove", (event) => {
    const rect = canvas.getBoundingClientRect();
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;
    if (drag) {
      state.yaw = drag.yaw + (event.clientX - drag.x) * 0.008;
      dirty();
      draw();
      tooltip.hidden = true;
      return;
    }
    const cube = hitTest(mx, my);
    if (cube !== hover) {
      hover = cube;
      draw();
    }
    showTooltip(cube, mx, my);
  });

  function endDrag() {
    drag = null;
    stage.classList.remove("dragging");
  }

  stage.addEventListener("pointerup", endDrag);
  stage.addEventListener("pointercancel", endDrag);
  stage.addEventListener("pointerleave", () => {
    hover = null;
    tooltip.hidden = true;
    draw();
  });

  stage.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      state.zoom = Math.min(1.8, Math.max(0.7, state.zoom + (event.deltaY > 0 ? -0.06 : 0.06)));
      dirty();
      draw();
    },
    { passive: false },
  );

  logBtn.addEventListener("click", () => {
    state.logScale = !state.logScale;
    dirty();
    draw();
  });

  flattenBtn.addEventListener("click", () => {
    state.flatten = !state.flatten;
    dirty();
    animateTo(state.flatten ? 0.22 : 1);
  });

  resetBtn.addEventListener("click", () => {
    Object.assign(state, DEFAULTS);
    dirty();
    animateTo(1);
  });

  window.addEventListener("resize", resize);

  fetch("./contributions.json")
    .then((res) => {
      if (!res.ok) throw new Error(`Failed to load contributions.json (${res.status})`);
      return res.json();
    })
    .then((payload) => {
      data = payload;
      weeks = groupWeeks(payload.days);
      maxCount = Math.max(...payload.days.map((d) => d.count), 1);
      const stats = computeStats(payload.days);
      renderStats(stats);
      renderHeatmap();
      dirty();
      resize();
      window.__CONTRIB_STATS__ = stats;
      window.__CONTRIB_DATA__ = payload;
    })
    .catch((err) => {
      $("total-heading").textContent = "Could not load";
      console.error(err);
    });
})();
