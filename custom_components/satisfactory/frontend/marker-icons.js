// FRM supplies IconID, not pixels. Prefer local game textures, then draw
// small high-contrast symbols for the corresponding signs and map stamps.
const icons = new Map();
function icon(id, label, file, path, degrees = 0) {
  icons.set(id, { label, file: file + ".png", path: new Path2D(path), degrees });
}
const arrow = "M10 2L19 11H13V19H7V11H1Z";
for (const [id, label, angle] of [
  [329, "Down", 180],
  [330, "Down left", 225],
  [331, "Down right", 135],
  [332, "Left", 270],
  [333, "Up left", 315],
  [334, "Up", 0],
  [335, "Up right", 45],
  [336, "Right", 90],
])
  icon(id, label, "TXUI_MIcon_Arrow_" + label.replace(/ (.)/, (_, c) => c.toUpperCase()), arrow, angle);

const drop = "M10 1Q3 10 3 12A7 7 0 0 0 17 12Q17 10 10 1";
const danger = "M10 1L20 18H0ZM9 7V13H11V7ZM9 14V16H11V14Z";
const radiation =
  "M8 10A2 2 0 1 0 12 10A2 2 0 1 0 8 10M1 10A9 9 0 0 1 5.5 2.2L8.5 7.4L7 10ZM19 10A9 9 0 0 0 14.5 2.2L11.5 7.4L13 10ZM5.5 17.8A9 9 0 0 0 14.5 17.8L11.5 12.6H8.5Z";
const crate = "M2 4H18V18H2ZM4 6V16H16V6ZM5 7L7 7L15 15H13ZM13 7H15L7 15H5Z";
const question = "M4 7Q4 1 10 1Q16 1 16 6Q16 9 12 11V13H8V10L12 7Q14 4 10 4Q8 4 8 7ZM8 15H12V19H8Z";
const thumb = "M2 8H5V18H2ZM6 8L10 2Q14 1 12 7H18L16 18H6Z";
const truck =
  "M1 5H12V8H16L19 12V15H1ZM13 10V12H17L15 10ZM3 16A2 2 0 1 0 7 16A2 2 0 1 0 3 16M13 16A2 2 0 1 0 17 16A2 2 0 1 0 13 16";
const turn = "M2 7L9 1V5H17V19H13V9H9V13Z";
for (const [id, label, file, path, angle] of [
  [337, "Water", "Drop", drop],
  [338, "Radiation", "Radiation", radiation],
  [339, "Thumbs up", "ThumbUp", thumb],
  [340, "Thumbs down", "ThumbDown", thumb, 180],
  [341, "Stop", "Stop_X", "M2 5L5 2L10 7L15 2L18 5L13 10L18 15L15 18L10 13L5 18L2 15L7 10Z"],
  [342, "Road down", "RoadArrow_Down", arrow, 180],
  [343, "U-turn", "RoadArrow_TurnAround", "M1 12H3V7A7 7 0 0 1 17 7V18H13V7A3 3 0 0 0 7 7V12H10L5 18Z"],
  [344, "Left turn", "RoadArrow_TurnLeft", turn],
  [345, "Right turn", "RoadArrow_TurnRight", "M18 7L11 1V5H3V19H7V9H11V13Z"],
  [346, "Road up", "RoadArrow_Up", arrow],
  [347, "Storage", "Crate", crate],
  [348, "Exit", "Exit", "M2 2H12V5H5V15H12V18H2ZM8 8H13V5L19 10L13 15V12H8Z"],
  [349, "Factory", "Factory", "M1 18V9L7 5V9L13 5V10H15V2H18L19 18ZM4 13V16H7V13ZM9 13V16H12V13Z"],
  [350, "Home", "Home", "M1 10L10 2L19 10H17V18H12V12H8V18H3V10Z"],
  [
    351,
    "Pioneer",
    "Pioneer",
    "M3 10V8Q3 1 10 1Q17 1 17 8V10H14L12 14H8L6 10ZM5 6V9H15V6ZM1 18L3 13L7 16H13L17 13L19 18Z",
  ],
  [352, "Power", "Power", "M9 1H16L11 8H17L6 20L9 12H3Z"],
  [353, "Tractor", "Tractor", truck],
  [354, "Explorer", "Explorer", truck],
  [355, "Truck", "Truck", truck],
  [
    356,
    "Train",
    "Train",
    "M4 2H16V14H14L18 19H14L12 16H8L6 19H2L6 14H4ZM6 5V9H14V5ZM6 11V13H8V11ZM12 11V13H14V11Z",
  ],
  [357, "Factory cart", "FactoryCart", truck],
  [358, "Drone", "Drone", "M0 5H8V7H5L10 10L15 7H12V5H20V7H18L14 12L12 15H8L6 12L2 7H0Z"],
  [362, "Warning", "Warning", danger],
  [
    644,
    "Recycle",
    "Recycle",
    "M4 7L8 1H12L16 7L12 9L10 5L8 9ZM2 10L6 12L5 14H9V18H3L0 14ZM18 10L20 14L17 18H11V14H15L14 12Z",
  ],
  [645, "Trash", "Trash", "M2 4H7V2H13V4H18V6H2ZM4 8H16L15 18H5Z"],
  [782, "Question", "QuestionMark", question],
])
  icon(id, label, "TXUI_MIcon_" + file, path, angle);
icon(598, "Check", "ficsit_checkmark_64", "M1 10L4 7L8 11L16 3L19 6L8 17Z");
for (const [id, label, file, path] of [
  [650, "Biomass", "Biomass", "M2 17Q0 3 18 2Q18 19 6 18L14 7Z"],
  [651, "Cave", "Cave", "M0 17L5 4L12 2L20 17H14L10 10L6 17Z"],
  [652, "Crash site", "Crash", "M10 1L13 9L19 6L15 17H5L1 6L7 9Z"],
  [653, "Crate", "Crate", crate],
  [654, "Creature", "Creature", "M2 3L6 7H14L18 3L16 15L10 18L4 15ZM5 9L7 12H9V10ZM15 9L13 12H11V10Z"],
  [656, "Unknown", "QMark", question],
  [657, "Fluids", "Fluids", drop],
  [659, "Hazard", "Radiation", radiation],
  [660, "Rock", "Rock", "M1 13L5 6L11 3L16 5L19 12L13 17H4Z"],
  [661, "Caution", "Warning", danger],
  [662, "Fruit", "Fruit", "M10 7Q1 3 3 13Q5 19 10 17Q17 20 18 11Q17 4 10 7M9 6Q10 1 16 1Q15 5 9 6"],
  [663, "Power slug", "Slug", "M1 15L5 11L6 6L9 9L12 6L14 10L17 5L19 7L17 14L12 17H3Z"],
])
  icon(id, label, "TXUI_" + file + "_Map", path);

const pin = new Path2D("M10 20Q2 11 3 8A7 7 0 1 1 17 8Q18 11 10 20M7 8A3 3 0 1 0 13 8A3 3 0 1 0 7 8");
export const iconName = (id, includeId = false) => {
  const spec = icons.get(id);
  if (!spec) return id == null ? "Pin" : "Icon " + id;
  return spec.label + (includeId ? " (#" + id + ")" : "");
};
export function markerArt(redraw) {
  const images = new Map();
  let files = new Set();
  function draw(c, obj, x, y, selected = false) {
    const spec = icons.get(obj.icon);
    const file = files.has(obj.icon + ".png") ? obj.icon + ".png" : spec?.file;
    if (files.has(file) && !images.has(file)) {
      const img = new Image();
      images.set(file, img);
      img.onload = redraw;
      img.src = "/local/satisfactory-marker-icons/" + file;
    }
    const img = images.get(file);
    const color = obj.color || "#edf6ff";
    c.save();
    c.translate(x, y);
    c.beginPath();
    c.arc(0, 0, 11, 0, Math.PI * 2);
    c.fillStyle = color;
    c.fill();
    c.lineWidth = selected ? 3 : 1.5;
    c.strokeStyle = selected ? "#fff" : "#091018";
    c.stroke();
    if (img?.naturalWidth) c.drawImage(img, -8, -8, 16, 16);
    else {
      const rgb = parseInt(color.slice(1), 16);
      c.fillStyle =
        (rgb >> 16) * 0.299 + ((rgb >> 8) & 255) * 0.587 + (rgb & 255) * 0.114 > 145
          ? "#091018"
          : "#fff";
      c.rotate(((spec?.degrees || 0) * Math.PI) / 180);
      c.scale(0.8, 0.8);
      c.translate(-10, -10);
      c.fill(spec?.path || pin, "evenodd");
    }
    c.restore();
  }
  return {
    draw,
    setFiles(list) {
      files = new Set(list);
    },
    choices() {
      const ids = new Set(icons.keys());
      for (const file of files) if (/^\d+\.png$/.test(file)) ids.add(parseInt(file, 10));
      return [...ids].sort((a, b) => iconName(a).localeCompare(iconName(b)));
    },
    dispose() {
      for (const img of images.values()) img.onload = null;
    },
  };
}
