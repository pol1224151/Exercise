const W = 378;
const H = 558;
const MAX_LAYERS = 130;
const MAX_TEXTS = 20;
const MIN_SIZE = 10;
const PALETTE = ["#000000","#586a8b","#fe9dbe","#e43032","#fff355","#11d4bd","#3f48bb","#ffffff","#8649d6","#ff65bb","#fb983b","#c4e437","#26cbf8","#99cdff","#a0a0a0","#da80fb","#e6226e","#ffc315","#009432","#0053dd","#713e27","#eba27f","#fae6e1","#ff35c2","#4cfdff","#68ff4c"];
const SHAPES = [
  ["circle", "圓"],
  ["square", "矩形"],
  ["roundedSquare", "圓角矩形"],
  ["triangle", "三角形"],
  ["star", "五角星"],
  ["heart", "愛心"],
  ["cross", "十字星"],
  ["balloon", "水滴"],
  ["halfCircle", "半圓"],
  ["moonCurve", "細彎弧"],
  ["moonEdge", "細新月"],
  ["pill", "膠囊"],
  ["glow", "模糊圓"]
];
const SHAPE_IDS = new Set(SHAPES.map(([id]) => id));
const SHAPE_NAMES = Object.fromEntries(SHAPES);
const SAMPLE = {
  layers: [
    { type: "circle", x: 189, y: 308, width: 214, height: 246, rotation: 0, color: "#fae6e1", opacity: 100, note: "臉" },
    { type: "halfCircle", x: 189, y: 214, width: 236, height: 128, rotation: 0, color: "#713e27", opacity: 100, note: "頭髮" },
    { type: "circle", x: 148, y: 304, width: 28, height: 36, rotation: 0, color: "#000000", opacity: 100, note: "左眼" },
    { type: "circle", x: 230, y: 304, width: 28, height: 36, rotation: 0, color: "#000000", opacity: 100, note: "右眼" },
    { type: "glow", x: 128, y: 344, width: 48, height: 28, rotation: 0, color: "#fe9dbe", opacity: 58, note: "左腮紅" },
    { type: "glow", x: 250, y: 344, width: 48, height: 28, rotation: 0, color: "#fe9dbe", opacity: 58, note: "右腮紅" },
    { type: "moonCurve", x: 189, y: 366, width: 56, height: 22, rotation: 0, color: "#e43032", opacity: 100, note: "嘴" }
  ],
  texts: [
    { text: "★", x: 292, y: 168, size: 28, rotation: 12, color: "#ffc315", opacity: 100 }
  ]
};

const canvas = document.getElementById("card");
const ctx = canvas.getContext("2d");
const state = {
  layers: [],
  texts: [],
  selected: null,
  color: "#fae6e1",
  ref: null,
  refOpacity: 0.45,
  drag: null
};

if (!CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
    const radius = Math.min(Number(r) || 0, w / 2, h / 2);
    this.moveTo(x + radius, y);
    this.arcTo(x + w, y, x + w, y + h, radius);
    this.arcTo(x + w, y + h, x, y + h, radius);
    this.arcTo(x, y + h, x, y, radius);
    this.arcTo(x, y, x + w, y, radius);
    this.closePath();
  };
}

function $(id) { return document.getElementById(id); }
function layerCount() { return state.layers.length + state.texts.length; }
function setStatus(text) { $("status").textContent = text; }
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}
function shapeName(type) { return SHAPE_NAMES[type] || type; }

function promptTab() {
  return document.querySelector('input[name="promptTab"]:checked').value;
}
function refreshPrompt() {
  $("promptBox").value = window.E7_PROMPTS[promptTab()];
}

async function copyPrompt(kind) {
  const text = window.E7_PROMPTS[kind];
  try {
    await navigator.clipboard.writeText(text);
    setStatus(kind === "draw" ? "已複製繪圖提示詞。" : "已複製修改提示詞。");
  } catch (err) {
    $("promptBox").value = text;
    $("promptBox").focus();
    $("promptBox").select();
    setStatus("無法直接複製，提示詞已選取，請手動複製。");
  }
}

function defaultLayer(type) {
  const wide = type === "pill" || type === "moonCurve" || type === "square" || type === "roundedSquare";
  return {
    kind: "shape",
    type,
    x: W / 2,
    y: H / 2,
    width: wide ? 120 : 80,
    height: type === "pill" || type === "moonCurve" ? 36 : type === "moonEdge" ? 120 : 80,
    rotation: 0,
    color: state.color,
    opacity: 100,
    note: ""
  };
}

function addShape(type) {
  if (layerCount() >= MAX_LAYERS) {
    setStatus("已達 130 層上限。");
    return;
  }
  state.layers.push(defaultLayer(type));
  state.selected = { kind: "shape", index: state.layers.length - 1 };
  render();
}

function addText() {
  if (layerCount() >= MAX_LAYERS || state.texts.length >= MAX_TEXTS) {
    setStatus(state.texts.length >= MAX_TEXTS ? "已達 20 個文字層上限。" : "已達 130 層上限。");
    return;
  }
  state.texts.push({
    kind: "text",
    text: "★",
    x: W / 2,
    y: H / 2,
    size: 36,
    rotation: 0,
    color: "#000000",
    opacity: 100,
    note: ""
  });
  state.selected = { kind: "text", index: state.texts.length - 1 };
  render();
}

function selectedItem() {
  if (!state.selected) return null;
  const list = state.selected.kind === "text" ? state.texts : state.layers;
  return list[state.selected.index] || null;
}

function drawShapeOn(target, layer) {
  const w = layer.width;
  const h = layer.height;
  target.save();
  target.translate(layer.x, layer.y);
  target.rotate(layer.rotation * Math.PI / 180);
  target.globalAlpha = layer.opacity / 100;
  target.fillStyle = layer.color;
  target.beginPath();
  if (layer.type === "circle" || layer.type === "glow") {
    if (layer.type === "glow") {
      const g = target.createRadialGradient(0, 0, Math.min(w, h) * 0.04, 0, 0, Math.max(w, h) / 2);
      g.addColorStop(0, layer.color);
      g.addColorStop(0.45, layer.color);
      g.addColorStop(1, "rgba(0,0,0,0)");
      target.fillStyle = g;
    }
    target.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else if (layer.type === "square") {
    target.rect(-w / 2, -h / 2, w, h);
  } else if (layer.type === "roundedSquare") {
    target.roundRect(-w / 2, -h / 2, w, h, Math.min(w, h) * 0.12);
  } else if (layer.type === "triangle") {
    target.moveTo(0, -h / 2);
    target.lineTo(w / 2, h / 2);
    target.lineTo(-w / 2, h / 2);
    target.closePath();
  } else if (layer.type === "star") {
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + i * Math.PI / 5;
      const rad = i % 2 === 0 ? 0.5 : 0.22;
      const x = Math.cos(ang) * w * rad;
      const y = Math.sin(ang) * h * rad;
      if (i === 0) target.moveTo(x, y); else target.lineTo(x, y);
    }
    target.closePath();
  } else if (layer.type === "heart") {
    target.moveTo(0, h * 0.38);
    target.bezierCurveTo(w * 0.52, h * 0.02, w * 0.48, -h * 0.42, 0, -h * 0.16);
    target.bezierCurveTo(-w * 0.48, -h * 0.42, -w * 0.52, h * 0.02, 0, h * 0.38);
  } else if (layer.type === "cross") {
    target.moveTo(0, -h / 2);
    target.lineTo(w * 0.07, -h * 0.07);
    target.lineTo(w / 2, 0);
    target.lineTo(w * 0.07, h * 0.07);
    target.lineTo(0, h / 2);
    target.lineTo(-w * 0.07, h * 0.07);
    target.lineTo(-w / 2, 0);
    target.lineTo(-w * 0.07, -h * 0.07);
    target.closePath();
  } else if (layer.type === "balloon") {
    target.moveTo(0, h / 2);
    target.bezierCurveTo(w * 0.52, h * 0.08, w * 0.5, -h * 0.38, 0, -h / 2);
    target.bezierCurveTo(-w * 0.5, -h * 0.38, -w * 0.52, h * 0.08, 0, h / 2);
  } else if (layer.type === "halfCircle") {
    target.ellipse(0, h / 2, w / 2, h, 0, Math.PI, 0);
    target.closePath();
  } else if (layer.type === "pill") {
    target.roundRect(-w / 2, -h / 2, w, h, Math.min(w, h) / 2);
  } else if (layer.type === "moonCurve") {
    target.moveTo(-w / 2, -h * 0.05);
    target.quadraticCurveTo(0, h * 0.72, w / 2, -h * 0.05);
    target.quadraticCurveTo(0, h * 0.28, -w / 2, -h * 0.05);
  } else if (layer.type === "moonEdge") {
    target.moveTo(-w * 0.18, -h / 2);
    target.quadraticCurveTo(w * 0.42, 0, w * 0.08, h / 2);
    target.quadraticCurveTo(w * 0.02, 0, -w * 0.18, -h / 2);
  }
  target.fill();
  target.restore();
}

function draw() {
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#efe7dc";
  ctx.fillRect(0, 0, W, H);
  if (state.ref) {
    ctx.save();
    ctx.globalAlpha = state.refOpacity;
    const scale = Math.max(W / state.ref.width, H / state.ref.height);
    const dw = state.ref.width * scale;
    const dh = state.ref.height * scale;
    ctx.drawImage(state.ref, (W - dw) / 2, (H - dh) / 2, dw, dh);
    ctx.restore();
  }
  for (const layer of state.layers) drawShapeOn(ctx, layer);
  for (const text of state.texts) {
    ctx.save();
    ctx.translate(text.x, text.y);
    ctx.rotate(text.rotation * Math.PI / 180);
    ctx.globalAlpha = text.opacity / 100;
    ctx.fillStyle = text.color;
    ctx.font = `${text.size}px "Noto Sans TC", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text.text, 0, 0);
    ctx.restore();
  }
  const item = selectedItem();
  if (item) {
    const boxW = item.width || item.size;
    const boxH = item.height || item.size;
    ctx.save();
    ctx.strokeStyle = "#e7b15a";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(item.x - boxW / 2, item.y - boxH / 2, boxW, boxH);
    ctx.restore();
  }
}

function renderList() {
  const list = $("layerList");
  list.innerHTML = "";
  const rows = [
    ...state.layers.map((layer, index) => ({ kind: "shape", index, layer })),
    ...state.texts.map((layer, index) => ({ kind: "text", index, layer }))
  ];
  rows.forEach((row, order) => {
    const li = document.createElement("li");
    const active = state.selected && state.selected.kind === row.kind && state.selected.index === row.index;
    if (active) li.className = "active";
    const name = row.kind === "text" ? `文字 ${row.layer.text}` : shapeName(row.layer.type);
    const note = row.layer.note ? " · " + row.layer.note : "";
    li.innerHTML = `<span><i class="swatch" style="background:${row.layer.color}"></i>${order + 1}. ${escapeHtml(name)}${escapeHtml(note)}</span><span>${row.layer.opacity}%</span>`;
    li.addEventListener("click", () => {
      state.selected = { kind: row.kind, index: row.index };
      render();
    });
    list.appendChild(li);
  });
  $("limitText").textContent = `${layerCount()} / 130 層`;
}

function fillFields() {
  const item = selectedItem();
  const ids = ["fX", "fY", "fW", "fH", "fR", "fO", "fText", "fNote"];
  ids.forEach((id) => { $(id).disabled = !item; });
  $("wLabel").firstChild.textContent = state.selected && state.selected.kind === "text" ? "字級" : "寬";
  $("hLabel").firstChild.textContent = "高";
  if (!item) return;
  $("fX").value = Math.round(item.x);
  $("fY").value = Math.round(item.y);
  $("fW").value = Math.round(item.width || item.size || 0);
  $("fH").value = Math.round(item.height || item.size || 0);
  $("fR").value = Math.round(item.rotation);
  $("fO").value = item.opacity;
  $("fText").disabled = state.selected.kind !== "text";
  $("fText").value = item.text || "";
  $("fNote").value = item.note || "";
  $("fH").disabled = state.selected.kind === "text";
}

function render() {
  draw();
  renderList();
  fillFields();
  [...$("palette").children].forEach((node) => node.classList.toggle("active", node.title === state.color));
}

function applyFields() {
  const item = selectedItem();
  if (!item) return;
  item.x = Number($("fX").value);
  item.y = Number($("fY").value);
  item.rotation = Number($("fR").value);
  item.opacity = Math.min(100, Math.max(1, Number($("fO").value) || 1));
  item.note = $("fNote").value;
  if (state.selected.kind === "shape") {
    item.width = Math.max(MIN_SIZE, Number($("fW").value) || MIN_SIZE);
    item.height = Math.max(MIN_SIZE, Number($("fH").value) || MIN_SIZE);
  } else {
    item.text = $("fText").value.slice(0, 15) || "★";
    item.size = Math.min(140, Math.max(20, Number($("fW").value) || item.size));
  }
  render();
}

function normalizeColor(color) {
  const value = String(color || "").trim().toLowerCase();
  return PALETTE.includes(value) ? value : null;
}

function finiteNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function extractJson(raw) {
  const text = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  return JSON.parse(text.slice(start, end + 1));
}

function parseLineList(raw) {
  const layers = [];
  const texts = [];
  const lines = raw.split(/\n/).map((line) => line.trim()).filter((line) => line.includes("|"));
  for (const line of lines) {
    const parts = line.split("|").map((part) => part.trim());
    if (parts.length < 6) continue;
    const kind = parts[1];
    const pos = (parts[2] || "").split(",").map((n) => Number(n.trim()));
    if (kind.startsWith("文字") || kind.startsWith("text:")) {
      texts.push({
        text: kind.replace(/^文字[:：]?/, "").replace(/^text:/, ""),
        x: pos[0],
        y: pos[1],
        size: Number(parts[3]),
        rotation: Number(parts[4]) || 0,
        color: parts[5],
        opacity: Number(parts[6]) || 100,
        note: parts[7] || ""
      });
      continue;
    }
    if (!SHAPE_IDS.has(kind)) continue;
    const size = (parts[3] || "").toLowerCase().split("x").map((n) => Number(n.trim()));
    layers.push({
      type: kind,
      x: pos[0],
      y: pos[1],
      width: size[0],
      height: size[1],
      rotation: Number(parts[4]) || 0,
      color: parts[5],
      opacity: Number(parts[6]) || 100,
      note: parts[7] || ""
    });
  }
  if (!layers.length && !texts.length) return null;
  return { layers, texts };
}

function importCard(raw) {
  let data = null;
  try {
    data = extractJson(raw);
  } catch (err) {
    data = null;
  }
  if (!data) data = parseLineList(raw);
  if (!data) {
    setStatus("讀不到圖層。請貼上 JSON 或擺放清單。");
    return;
  }
  const layers = Array.isArray(data.layers) ? data.layers : [];
  const texts = Array.isArray(data.texts) ? data.texts : [];
  if (!layers.length && !texts.length) {
    setStatus("內容裡沒有圖層。");
    return;
  }
  if (layers.length + texts.length > MAX_LAYERS || texts.length > MAX_TEXTS) {
    setStatus("超過 130 層或 20 個文字層，沒有匯入。");
    return;
  }
  const nextLayers = [];
  for (const layer of layers) {
    const color = normalizeColor(layer.color);
    const width = finiteNumber(layer.width, NaN);
    const height = finiteNumber(layer.height, NaN);
    if (!SHAPE_IDS.has(layer.type) || !color || !Number.isFinite(width) || !Number.isFinite(height)) {
      setStatus("有圖層使用了不允許的圖形、顏色或尺寸，沒有匯入。");
      return;
    }
    nextLayers.push({
      kind: "shape",
      type: layer.type,
      x: finiteNumber(layer.x, W / 2),
      y: finiteNumber(layer.y, H / 2),
      width: Math.max(MIN_SIZE, width),
      height: Math.max(MIN_SIZE, height),
      rotation: finiteNumber(layer.rotation, 0),
      color,
      opacity: Math.min(100, Math.max(1, finiteNumber(layer.opacity, 100))),
      note: layer.note || ""
    });
  }
  const nextTexts = [];
  for (const text of texts) {
    const color = normalizeColor(text.color);
    if (!color || !String(text.text || "").trim()) {
      setStatus("有文字層缺少內容或顏色不在 26 色內，沒有匯入。");
      return;
    }
    nextTexts.push({
      kind: "text",
      text: String(text.text).slice(0, 15),
      x: finiteNumber(text.x, W / 2),
      y: finiteNumber(text.y, H / 2),
      size: Math.min(140, Math.max(20, finiteNumber(text.size, 32))),
      rotation: finiteNumber(text.rotation, 0),
      color,
      opacity: Math.min(100, Math.max(1, finiteNumber(text.opacity, 100))),
      note: text.note || ""
    });
  }
  state.layers = nextLayers;
  state.texts = nextTexts;
  state.selected = nextLayers.length ? { kind: "shape", index: 0 } : { kind: "text", index: 0 };
  setStatus(`已匯入 ${layerCount()} 層。`);
  render();
}

function cardData() {
  return {
    layers: state.layers.map(({ type, x, y, width, height, rotation, color, opacity, note }) => ({ type, x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height), rotation: Math.round(rotation), color, opacity, note })),
    texts: state.texts.map(({ text, x, y, size, rotation, color, opacity, note }) => ({ text, x: Math.round(x), y: Math.round(y), size: Math.round(size), rotation: Math.round(rotation), color, opacity, note }))
  };
}

function exportCard() {
  $("jsonBox").value = JSON.stringify(cardData(), null, 2);
  setStatus("已匯出目前圖層。");
}

function exportList() {
  const lines = ["圖形由底層排到上層，文字永遠在最上層。", ""];
  state.layers.forEach((layer, index) => {
    lines.push(`${index + 1} | ${layer.type} | ${Math.round(layer.x)},${Math.round(layer.y)} | ${Math.round(layer.width)}x${Math.round(layer.height)} | ${Math.round(layer.rotation)} | ${layer.color} | ${layer.opacity} | ${layer.note || shapeName(layer.type)}`);
  });
  if (state.texts.length) {
    lines.push("", "文字");
    state.texts.forEach((text, index) => {
      lines.push(`${index + 1} | 文字:${text.text} | ${Math.round(text.x)},${Math.round(text.y)} | ${Math.round(text.size)} | ${Math.round(text.rotation)} | ${text.color} | ${text.opacity} | ${text.note || "文字"}`);
    });
  }
  lines.push("", `合計 ${layerCount()} / 130 層，文字 ${state.texts.length} / 20`);
  $("jsonBox").value = lines.join("\n");
  setStatus("已匯出擺放清單。");
}

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (W / rect.width),
    y: (event.clientY - rect.top) * (H / rect.height)
  };
}

function hitTest(point) {
  for (let i = state.texts.length - 1; i >= 0; i--) {
    const item = state.texts[i];
    if (Math.abs(point.x - item.x) <= item.size && Math.abs(point.y - item.y) <= item.size) return { kind: "text", index: i };
  }
  for (let i = state.layers.length - 1; i >= 0; i--) {
    const item = state.layers[i];
    if (Math.abs(point.x - item.x) <= item.width / 2 && Math.abs(point.y - item.y) <= item.height / 2) return { kind: "shape", index: i };
  }
  return null;
}

function drawShapeIcon(target, type) {
  target.clearRect(0, 0, 36, 36);
  target.fillStyle = "#efe7dc";
  target.fillRect(0, 0, 36, 36);
  drawShapeOn(target, {
    type,
    x: 18,
    y: 18,
    width: type === "moonEdge" ? 22 : 26,
    height: type === "pill" || type === "moonCurve" ? 14 : 26,
    rotation: 0,
    color: "#713e27",
    opacity: 100
  });
}

function buildChrome() {
  const shapeBox = $("shapeButtons");
  SHAPES.forEach(([id, name]) => {
    const button = document.createElement("button");
    button.type = "button";
    const icon = document.createElement("canvas");
    icon.width = 36;
    icon.height = 36;
    drawShapeIcon(icon.getContext("2d"), id);
    button.appendChild(icon);
    button.appendChild(document.createTextNode(name));
    button.addEventListener("click", () => addShape(id));
    shapeBox.appendChild(button);
  });
  const palette = $("palette");
  PALETTE.forEach((color) => {
    const button = document.createElement("button");
    button.type = "button";
    button.style.background = color;
    button.title = color;
    button.addEventListener("click", () => {
      state.color = color;
      const item = selectedItem();
      if (item) item.color = color;
      render();
    });
    palette.appendChild(button);
  });
}

$("copyDraw").addEventListener("click", () => copyPrompt("draw"));
$("copyRevise").addEventListener("click", () => copyPrompt("revise"));
document.querySelectorAll('input[name="promptTab"]').forEach((input) => input.addEventListener("change", refreshPrompt));
$("refFile").addEventListener("change", (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const image = new Image();
  image.onload = () => { state.ref = image; render(); setStatus("已載入參考圖。"); };
  image.src = URL.createObjectURL(file);
});
$("refOpacity").addEventListener("input", (event) => {
  state.refOpacity = Number(event.target.value) / 100;
  draw();
});
["fX", "fY", "fW", "fH", "fR", "fO", "fText", "fNote"].forEach((id) => $(id).addEventListener("change", applyFields));
$("addTextBtn").addEventListener("click", addText);
$("dupBtn").addEventListener("click", () => {
  const item = selectedItem();
  if (!item || layerCount() >= MAX_LAYERS) return;
  const copy = { ...item, x: item.x + 8, y: item.y + 8 };
  if (state.selected.kind === "text") {
    if (state.texts.length >= MAX_TEXTS) {
      setStatus("已達 20 個文字層上限。");
      return;
    }
    state.texts.push(copy);
    state.selected = { kind: "text", index: state.texts.length - 1 };
  } else {
    state.layers.push(copy);
    state.selected = { kind: "shape", index: state.layers.length - 1 };
  }
  render();
});
$("delBtn").addEventListener("click", () => {
  if (!state.selected) return;
  const list = state.selected.kind === "text" ? state.texts : state.layers;
  list.splice(state.selected.index, 1);
  state.selected = null;
  render();
});
function moveSelected(dir) {
  if (!state.selected) return;
  const list = state.selected.kind === "text" ? state.texts : state.layers;
  const i = state.selected.index;
  const j = i + dir;
  if (j < 0 || j >= list.length) return;
  const [item] = list.splice(i, 1);
  list.splice(j, 0, item);
  state.selected.index = j;
  render();
}
$("upBtn").addEventListener("click", () => moveSelected(1));
$("downBtn").addEventListener("click", () => moveSelected(-1));
$("importBtn").addEventListener("click", () => importCard($("jsonBox").value));
$("sampleBtn").addEventListener("click", () => {
  $("jsonBox").value = JSON.stringify(SAMPLE, null, 2);
  importCard($("jsonBox").value);
});
$("exportBtn").addEventListener("click", exportCard);
$("listBtn").addEventListener("click", exportList);
$("clearBtn").addEventListener("click", () => {
  state.layers = [];
  state.texts = [];
  state.selected = null;
  setStatus("已清空圖層。");
  render();
});
canvas.addEventListener("pointerdown", (event) => {
  const point = canvasPoint(event);
  const hit = hitTest(point);
  state.selected = hit;
  if (hit) {
    const item = selectedItem();
    state.drag = { dx: point.x - item.x, dy: point.y - item.y };
    canvas.setPointerCapture(event.pointerId);
  }
  render();
});
canvas.addEventListener("pointermove", (event) => {
  if (!state.drag) return;
  const point = canvasPoint(event);
  const item = selectedItem();
  if (!item) return;
  item.x = point.x - state.drag.dx;
  item.y = point.y - state.drag.dy;
  render();
});
canvas.addEventListener("pointerup", () => { state.drag = null; });

buildChrome();
refreshPrompt();
render();
