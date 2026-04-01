const fs = require('fs');
const path = require('path');
const { ipcRenderer } = require('electron');
const { jsPDF } = require('jspdf');

try {
  var db = require('./db');
} catch (e) {
  alert('Erreur DB: ' + e.message);
}

const form = document.getElementById('chapter-form');
const saveBtn = document.getElementById('save-btn');
const newBtn = document.getElementById('new-btn');
const exportPdfBtn = document.getElementById('export-pdf-btn');
const chaptersTbody = document.getElementById('chapters-tbody');

const marineCanvas = document.getElementById('marine-canvas');
const marineCtx = marineCanvas.getContext('2d', { willReadFrequently: true });

const paintPartSelect = document.getElementById('paint-part');
const paintColorInput = document.getElementById('paint-color');
const applyColorBtn = document.getElementById('apply-color-btn');
const resetColorsBtn = document.getElementById('reset-colors-btn');

let currentId = null;
let currentInsignia = '';
let selectedPart = 'helmet';

const defaultArmorColors = {
  helmet: '#ffffff',
  shoulders: '#ffffff',
  arms: '#ffffff',
  torso: '#ffffff',
  legs: '#ffffff'
};

let armorColors = { ...defaultArmorColors };

const marineImage = new Image();
marineImage.src = 'custom-marine.png';

const maskImage = new Image();
maskImage.src = 'custom-mask.png';

const offscreenMaskCanvas = document.createElement('canvas');
const offscreenMaskCtx = offscreenMaskCanvas.getContext('2d', { willReadFrequently: true });

function syncUiFromSelectedPart() {
  paintPartSelect.value = selectedPart;
  paintColorInput.value = armorColors[selectedPart];
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return {
    r: parseInt(clean.substring(0, 2), 16),
    g: parseInt(clean.substring(2, 4), 16),
    b: parseInt(clean.substring(4, 6), 16)
  };
}

function rgbDistance(a, b) {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function getMaskPartFromRgb(r, g, b, a = 255) {
  if (a === 0) return null;

  const pixel = { r, g, b };

  // Couleurs exactes détectées dans ton masque
  const references = [
    { part: 'helmet', color: { r: 237, g: 28, b: 36 } },
    { part: 'shoulders', color: { r: 255, g: 242, b: 0 } },
    { part: 'arms', color: { r: 255, g: 174, b: 201 } },
    { part: 'torso', color: { r: 34, g: 177, b: 76 } },
    { part: 'legs', color: { r: 63, g: 72, b: 204 } }
  ];

  let bestPart = null;
  let bestDistance = Infinity;

  for (const ref of references) {
    const dist = rgbDistance(pixel, ref.color);
    if (dist < bestDistance) {
      bestDistance = dist;
      bestPart = ref.part;
    }
  }

  return bestDistance <= 80 ? bestPart : null;
}

function cloneArmorColors(data) {
  return {
    helmet: data?.helmet || defaultArmorColors.helmet,
    shoulders:
      data?.shoulders ||
      data?.leftShoulder ||
      data?.rightShoulder ||
      defaultArmorColors.shoulders,
    arms:
      data?.arms ||
      data?.leftArm ||
      data?.rightArm ||
      defaultArmorColors.arms,
    torso: data?.torso || defaultArmorColors.torso,
    legs:
      data?.legs ||
      data?.leftLeg ||
      data?.rightLeg ||
      defaultArmorColors.legs
  };
}

function prepareMaskCanvas() {
  offscreenMaskCanvas.width = marineCanvas.width;
  offscreenMaskCanvas.height = marineCanvas.height;
  offscreenMaskCtx.clearRect(0, 0, offscreenMaskCanvas.width, offscreenMaskCanvas.height);
  offscreenMaskCtx.drawImage(maskImage, 0, 0, offscreenMaskCanvas.width, offscreenMaskCanvas.height);
}

function drawSelectionOverlay() {
  if (!selectedPart) return;

  const imageData = offscreenMaskCtx.getImageData(0, 0, offscreenMaskCanvas.width, offscreenMaskCanvas.height);
  const data = imageData.data;

  marineCtx.save();
  marineCtx.fillStyle = 'rgba(255,255,255,0.18)';

  for (let y = 0; y < offscreenMaskCanvas.height; y++) {
    for (let x = 0; x < offscreenMaskCanvas.width; x++) {
      const i = (y * offscreenMaskCanvas.width + x) * 4;
      const part = getMaskPartFromRgb(data[i], data[i + 1], data[i + 2], data[i + 3]);
      if (part === selectedPart) {
        marineCtx.fillRect(x, y, 1, 1);
      }
    }
  }

  marineCtx.restore();
}

function drawMarine() {
  if (!marineImage.complete || !maskImage.complete) return;

  prepareMaskCanvas();

  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = marineCanvas.width;
  tempCanvas.height = marineCanvas.height;
  const tempCtx = tempCanvas.getContext('2d', { willReadFrequently: true });

  tempCtx.clearRect(0, 0, tempCanvas.width, tempCanvas.height);
  tempCtx.drawImage(maskImage, 0, 0, tempCanvas.width, tempCanvas.height);

  const imageData = tempCtx.getImageData(0, 0, tempCanvas.width, tempCanvas.height);
  const data = imageData.data;

  for (let i = 0; i < data.length; i += 4) {
    const part = getMaskPartFromRgb(data[i], data[i + 1], data[i + 2], data[i + 3]);

    if (!part) {
      data[i + 3] = 0;
      continue;
    }

    const replacement = hexToRgb(armorColors[part]);
    data[i] = replacement.r;
    data[i + 1] = replacement.g;
    data[i + 2] = replacement.b;
    data[i + 3] = 255;
  }

  tempCtx.putImageData(imageData, 0, 0);

  marineCtx.clearRect(0, 0, marineCanvas.width, marineCanvas.height);

  // fond blanc
  marineCtx.fillStyle = '#ffffff';
  marineCtx.fillRect(0, 0, marineCanvas.width, marineCanvas.height);

  // couche couleur
  marineCtx.drawImage(tempCanvas, 0, 0);

  // template en mode multiply pour garder les traits noirs
  marineCtx.save();
  marineCtx.globalCompositeOperation = 'multiply';
  marineCtx.drawImage(marineImage, 0, 0, marineCanvas.width, marineCanvas.height);
  marineCtx.restore();

  drawSelectionOverlay();
}

function getClickedPart(event) {
  const rect = marineCanvas.getBoundingClientRect();
  const scaleX = marineCanvas.width / rect.width;
  const scaleY = marineCanvas.height / rect.height;

  const x = Math.floor((event.clientX - rect.left) * scaleX);
  const y = Math.floor((event.clientY - rect.top) * scaleY);

  const pixel = offscreenMaskCtx.getImageData(x, y, 1, 1).data;
  return getMaskPartFromRgb(pixel[0], pixel[1], pixel[2], pixel[3]);
}

function tryInitialDraw() {
  if (marineImage.complete && maskImage.complete) {
    syncUiFromSelectedPart();
    drawMarine();
  }
}

marineImage.onload = tryInitialDraw;
maskImage.onload = tryInitialDraw;

marineImage.onerror = () => {
  alert("Impossible de charger 'custom-marine.png'.");
};

maskImage.onerror = () => {
  alert("Impossible de charger 'custom-mask.png'.");
};

marineCanvas.addEventListener('click', (event) => {
  const clickedPart = getClickedPart(event);
  if (!clickedPart) return;

  selectedPart = clickedPart;
  syncUiFromSelectedPart();
  drawMarine();
});

paintPartSelect.addEventListener('change', () => {
  selectedPart = paintPartSelect.value;
  syncUiFromSelectedPart();
  drawMarine();
});

paintColorInput.addEventListener('input', () => {
  armorColors[selectedPart] = paintColorInput.value;
  drawMarine();
});

applyColorBtn.addEventListener('click', () => {
  armorColors[selectedPart] = paintColorInput.value;
  drawMarine();
});

resetColorsBtn.addEventListener('click', () => {
  armorColors = { ...defaultArmorColors };
  syncUiFromSelectedPart();
  drawMarine();
});

function refreshChaptersList() {
  const chapters = db.getAllChapters();
  chaptersTbody.innerHTML = '';

  chapters.forEach(ch => {
    const row = document.createElement('tr');

    const nameCell = document.createElement('td');
    nameCell.textContent = ch.name || 'Chapitre sans nom';

    const actionsCell = document.createElement('td');

    const loadChapterBtn = document.createElement('button');
    loadChapterBtn.textContent = 'Charger';
    loadChapterBtn.onclick = () => {
      setFormData(ch);
      currentId = ch.id;
      currentInsignia = ch.insignia || '';
    };

    const deleteBtn = document.createElement('button');
    deleteBtn.textContent = 'Supprimer';
    deleteBtn.onclick = () => {
      if (confirm('Supprimer ce chapitre ?')) {
        db.deleteChapter(ch.id);
        refreshChaptersList();

        if (currentId === ch.id) {
          form.reset();
          currentId = null;
          currentInsignia = '';
          armorColors = { ...defaultArmorColors };
          selectedPart = 'helmet';
          syncUiFromSelectedPart();
          drawMarine();
        }
      }
    };

    actionsCell.appendChild(loadChapterBtn);
    actionsCell.appendChild(deleteBtn);

    row.appendChild(nameCell);
    row.appendChild(actionsCell);
    chaptersTbody.appendChild(row);
  });
}

refreshChaptersList();

async function getFormData() {
  const name = document.getElementById('name').value;
  const history = document.getElementById('history').value;
  const homeworld = document.getElementById('homeworld').value;
  const chapterMaster = document.getElementById('chapterMaster').value;

  const insigniaInput = document.getElementById('insignia');
  let insignia = currentInsignia;

  if (insigniaInput.files[0]) {
    insignia = await new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = e => resolve(e.target.result);
      reader.readAsDataURL(insigniaInput.files[0]);
    });
  }

  return {
    name,
    history,
    homeworld,
    chapterMaster,
    insignia,
    armorColors: { ...armorColors }
  };
}

function setFormData(data) {
  document.getElementById('name').value = data.name || '';
  document.getElementById('history').value = data.history || '';
  document.getElementById('homeworld').value = data.homeworld || '';
  document.getElementById('chapterMaster').value = data.chapterMaster || '';

  currentInsignia = data.insignia || '';
  armorColors = cloneArmorColors(data.armorColors);
  selectedPart = 'helmet';
  syncUiFromSelectedPart();
  drawMarine();
}

saveBtn.addEventListener('click', async () => {
  try {
    const data = await getFormData();

    if (currentId) {
      db.updateChapter(currentId, data);
      alert('Chapitre mis à jour !');
    } else {
      const result = db.insertChapter(data);
      currentId = result.lastInsertRowid;
      alert('Chapitre sauvegardé !');
    }

    refreshChaptersList();
  } catch (error) {
    alert('Erreur lors de la sauvegarde: ' + error.message);
  }
});

newBtn.addEventListener('click', () => {
  form.reset();
  currentId = null;
  currentInsignia = '';
  armorColors = { ...defaultArmorColors };
  selectedPart = 'helmet';
  syncUiFromSelectedPart();
  drawMarine();
});

exportPdfBtn.addEventListener('click', async () => {
  try {
    const data = await getFormData();
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4'
    });

    let y = 20;

    doc.setFontSize(16);
    doc.text('Chapitre Space Marine', 20, y);
    y += 12;

    doc.setFontSize(12);
    doc.text(`Nom : ${data.name || ''}`, 20, y);
    y += 8;

    doc.text(`Monde/Vaisseau : ${data.homeworld || ''}`, 20, y);
    y += 8;

    doc.text(`Maître de Chapitre : ${data.chapterMaster || ''}`, 20, y);
    y += 10;

    const historyLines = doc.splitTextToSize(`Histoire : ${data.history || ''}`, 170);
    doc.text(historyLines, 20, y);
    y += historyLines.length * 6 + 8;

    // Image du Space Marine coloré
    const canvasImage = marineCanvas.toDataURL('image/png');
    doc.addImage(canvasImage, 'PNG', 20, y, 120, 166);

    // Ajouter une page pour l’insigne si nécessaire
    if (data.insignia) {
      doc.addPage();
      doc.setFontSize(16);
      doc.text('Insigne du Chapitre', 20, 20);

      try {
        doc.addImage(data.insignia, 'PNG', 20, 30, 80, 80);
      } catch (imgError) {
        doc.setFontSize(12);
        doc.text("Impossible d'ajouter l'insigne au PDF.", 20, 35);
        console.error('Erreur image insigne :', imgError);
      }
    }

    // Vraie boîte de dialogue système
    const result = await ipcRenderer.invoke('save-pdf-dialog');

    if (result.canceled || !result.filePath) {
      return;
    }

    const pdfBuffer = Buffer.from(doc.output('arraybuffer'));
    fs.writeFileSync(result.filePath, pdfBuffer);

    alert('PDF exporté avec succès !');
  } catch (error) {
    alert("Erreur lors de l'export PDF : " + error.message);
    console.error(error);
  }
});