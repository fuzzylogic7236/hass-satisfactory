class SatisfactoryMapCard extends HTMLElement {
  setConfig(config) {
    if (!config.entity) throw new Error("Specify a factory map sensor entity");
    this.config = config;
    this.render();
  }

  set hass(hass) {
    this._hass = hass;
    this.render();
  }

  getCardSize() { return 5; }

  render() {
    if (!this.config || !this._hass) return;
    this.replaceChildren();
    const card = document.createElement("ha-card");
    card.header = this.config.title || "Factory map";
    const map = document.createElement("div");
    Object.assign(map.style, {
      position: "relative", aspectRatio: "1", overflow: "hidden",
      backgroundColor: "var(--secondary-background-color)", margin: "16px",
    });
    if (this.config.image) {
      const image = document.createElement("img");
      image.src = this.config.image;
      Object.assign(image.style, { width: "100%", height: "100%", objectFit: "fill" });
      map.append(image);
    }
    const entity = this._hass.states[this.config.entity];
    if (!entity || entity.state === "unavailable" || entity.state === "unknown") {
      map.textContent = "Map data unavailable";
    } else {
      const bounds = Object.assign(
        { min_x: -375000, max_x: 375000, min_y: -375000, max_y: 375000 },
        this.config.bounds || {}
      );
      for (const [key, color] of [["buildings", "#ff9800"], ["markers", "#03a9f4"], ["players", "#e91e63"]]) {
        for (const item of entity.attributes[key] || []) {
          const loc = item.location || {};
          if (!Number.isFinite(loc.x) || !Number.isFinite(loc.y)) continue;
          const x = 100 * (loc.x - bounds.min_x) / (bounds.max_x - bounds.min_x);
          const y = 100 * (loc.y - bounds.min_y) / (bounds.max_y - bounds.min_y);
          if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 100 || y < 0 || y > 100) continue;
          const dot = document.createElement("span");
          dot.title = `${item.name || key} (${Math.round(loc.x)}, ${Math.round(loc.y)})`;
          Object.assign(dot.style, {
            position: "absolute", left: `${x}%`, top: `${y}%`,
            width: key === "buildings" ? "5px" : "9px",
            height: key === "buildings" ? "5px" : "9px",
            borderRadius: "50%", background: color, transform: "translate(-50%, -50%)",
          });
          map.append(dot);
        }
      }
    }
    card.append(map);
    this.append(card);
  }
}

if (!customElements.get("satisfactory-map-card")) {
  customElements.define("satisfactory-map-card", SatisfactoryMapCard);
}
