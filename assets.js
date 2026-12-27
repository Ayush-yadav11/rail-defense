const sprites = {};

function placeholder(key, size, color) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  x.fillStyle = color;
  x.fillRect(0, 0, size, size);
  x.strokeStyle = 'rgba(0,0,0,0.3)';
  x.lineWidth = 4; // half is clipped, leaving a 2px border
  x.strokeRect(0, 0, size, size);
  const name = key.slice(key.indexOf('/') + 1, -4);
  x.font = `bold ${size / 4}px system-ui, sans-serif`;
  const px = Math.min(size / 4, (size / 4) * (size * 0.86) / x.measureText(name).width);
  x.font = `bold ${px}px system-ui, sans-serif`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.lineWidth = px / 5;
  x.strokeStyle = 'rgba(0,0,0,0.7)';
  x.strokeText(name, size / 2, size / 2);
  x.fillStyle = '#fff';
  x.fillText(name, size / 2, size / 2);
  return c;
}

function sprite(key) { return sprites[key]; }

function paintIcons() {
  for (const c of document.querySelectorAll('canvas[data-sprite]')) {
    const { size } = DATA.assets[c.dataset.sprite];
    c.width = c.height = size;
    c.getContext('2d').drawImage(sprite(c.dataset.sprite), 0, 0, size, size);
  }
}

for (const [key, { size, color }] of Object.entries(DATA.assets)) {
  sprites[key] = placeholder(key, size, color);
  const img = new Image();
  img.onload = () => {
    // Shrink big art once here: scaling a 1000 px file down every frame is slow and shimmers.
    const c = document.createElement('canvas');
    c.width = c.height = size * DATA.look.spriteDetail;
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, 0, 0, c.width, c.height);
    c.isArt = true;
    sprites[key] = c;
    paintIcons();
  };
  img.onerror = () => console.warn('Missing asset: assets/' + key);
  img.src = 'assets/' + key;
}
