const fetchBtn = document.getElementById('fetchBtn');
const downloadBtn = document.getElementById('downloadBtn');
const listEl = document.getElementById('imageList');
const statusEl = document.getElementById('status');
const selectionBar = document.getElementById('selectionBar');
const selectAllBtn = document.getElementById('selectAllBtn');
const invertBtn = document.getElementById('invertBtn');
const selectNoneBtn = document.getElementById('selectNoneBtn');
const selectedCountEl = document.getElementById('selectedCount');
const typeFiltersEl = document.getElementById('typeFilters');
const exportUrlsInput = document.getElementById('exportUrls');
const splitByTypeInput = document.getElementById('splitByType');
const convertToWebpInput = document.getElementById('convertToWebp');
const namingRuleSelect = document.getElementById('namingRule');

const MAX_CONCURRENCY = 6;
const METADATA_CONCURRENCY = 4;
const TYPE_ORDER = ['jpg', 'png', 'gif', 'webp', 'svg', 'avif', 'bmp', 'ico', 'tiff', 'other'];
const TYPE_LABELS = {
  jpg: 'JPG',
  png: 'PNG',
  gif: 'GIF',
  webp: 'WEBP',
  svg: 'SVG',
  avif: 'AVIF',
  bmp: 'BMP',
  ico: 'ICO',
  tiff: 'TIFF',
  other: '其他'
};
const MIME_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'image/tiff': 'tiff'
};
const NAMING_RULES = new Set(['sequence', 'original', 'date-sequence']);
const DEFAULT_SETTINGS = {
  exportUrls: false,
  splitByType: false,
  convertToWebp: false,
  namingRule: 'sequence'
};

let allImages = [];
let selectedUrls = new Set();
let isDownloading = false;
let renderVersion = 0;
let settings = { ...DEFAULT_SETTINGS };
const fileSizeCache = new Map();
const settingsReady = loadSettings();

fetchBtn.addEventListener('click', async () => {
  statusEl.textContent = '正在抓取页面图片...';
  listEl.replaceChildren();
  selectionBar.hidden = true;
  downloadBtn.hidden = true;
  fetchBtn.disabled = true;
  allImages = [];
  selectedUrls = new Set();
  renderVersion += 1;

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const result = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: collectPageImages
    });
    const images = (result && result[0] && result[0].result) || [];
    const seenUrls = new Set();

    images.forEach(image => {
      if (!image || !image.url || seenUrls.has(image.url)) return;
      seenUrls.add(image.url);
      allImages.push({
        url: image.url,
        type: detectImageType(image.url),
        width: 0,
        height: 0,
        bytes: undefined
      });
    });

    if (!allImages.length) {
      statusEl.textContent = '未找到图片。';
      return;
    }

    selectedUrls = new Set(allImages.map(image => image.url));
    renderImages();
    selectionBar.hidden = false;
    downloadBtn.hidden = false;
    statusEl.textContent = `找到 ${allImages.length} 张图片，已默认全选。`;
  } catch (err) {
    statusEl.textContent = '错误: ' + err.message;
  } finally {
    fetchBtn.disabled = false;
  }
});

selectAllBtn.addEventListener('click', () => {
  selectedUrls = new Set(allImages.map(image => image.url));
  syncSelectionUi();
});

invertBtn.addEventListener('click', () => {
  const inverted = new Set();
  allImages.forEach(image => {
    if (!selectedUrls.has(image.url)) inverted.add(image.url);
  });
  selectedUrls = inverted;
  syncSelectionUi();
});

selectNoneBtn.addEventListener('click', () => {
  selectedUrls.clear();
  syncSelectionUi();
});

exportUrlsInput.addEventListener('change', () => {
  updateSetting('exportUrls', exportUrlsInput.checked);
});

splitByTypeInput.addEventListener('change', () => {
  updateSetting('splitByType', splitByTypeInput.checked);
});

convertToWebpInput.addEventListener('change', () => {
  updateSetting('convertToWebp', convertToWebpInput.checked);
});

namingRuleSelect.addEventListener('change', () => {
  updateSetting('namingRule', namingRuleSelect.value);
});

downloadBtn.addEventListener('click', startDownload);

function renderImages() {
  const version = ++renderVersion;
  const itemsByUrl = new Map();
  listEl.replaceChildren();

  allImages.forEach((image, index) => {
    const item = document.createElement('label');
    item.className = 'img-item';
    item.dataset.url = image.url;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = selectedUrls.has(image.url);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) {
        selectedUrls.add(image.url);
      } else {
        selectedUrls.delete(image.url);
      }
      syncSelectionUi();
    });

    const preview = document.createElement('img');
    preview.src = image.url;
    preview.alt = `${TYPE_LABELS[image.type]} 图片 ${index + 1}`;
    preview.title = image.url;
    preview.loading = 'lazy';
    preview.decoding = 'async';

    const badge = document.createElement('span');
    badge.className = 'type-badge';
    badge.textContent = TYPE_LABELS[image.type];

    const meta = document.createElement('div');
    meta.className = 'img-meta';
    const dimensions = document.createElement('span');
    dimensions.className = 'img-meta-dims';
    const fileSize = document.createElement('span');
    fileSize.className = 'img-meta-size';
    meta.append(dimensions, fileSize);

    const updateDimensions = () => {
      if (preview.naturalWidth && preview.naturalHeight) {
        image.width = preview.naturalWidth;
        image.height = preview.naturalHeight;
      }
      updateImageMeta(image, item);
    };

    preview.addEventListener('load', updateDimensions);
    preview.addEventListener('error', () => {
      image.width = 0;
      image.height = 0;
      updateImageMeta(image, item);
    });

    item.append(checkbox, preview, badge, meta);
    listEl.appendChild(item);
    itemsByUrl.set(image.url, item);
    updateImageMeta(image, item);

    if (preview.complete) updateDimensions();
  });

  renderTypeFilters();
  syncSelectionUi();
  loadImageSizes(version, itemsByUrl).catch(() => {});
}

function renderTypeFilters() {
  const counts = new Map();
  allImages.forEach(image => {
    counts.set(image.type, (counts.get(image.type) || 0) + 1);
  });

  const groups = Array.from(counts.entries()).sort(
    (a, b) => TYPE_ORDER.indexOf(a[0]) - TYPE_ORDER.indexOf(b[0])
  );

  typeFiltersEl.replaceChildren();
  groups.forEach(([type, count]) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'secondary type-chip';
    chip.dataset.type = type;
    chip.textContent = `${TYPE_LABELS[type]} (${count})`;
    chip.addEventListener('click', () => toggleImageType(type));
    typeFiltersEl.appendChild(chip);
  });
}

function toggleImageType(type) {
  const group = allImages.filter(image => image.type === type);
  if (!group.length) return;

  const allSelected = group.every(image => selectedUrls.has(image.url));
  group.forEach(image => {
    if (allSelected) {
      selectedUrls.delete(image.url);
    } else {
      selectedUrls.add(image.url);
    }
  });
  syncSelectionUi();
}

function syncSelectionUi() {
  const total = allImages.length;
  const selected = selectedUrls.size;

  listEl.querySelectorAll('.img-item').forEach(item => {
    const isSelected = selectedUrls.has(item.dataset.url);
    const checkbox = item.querySelector('input[type="checkbox"]');
    checkbox.checked = isSelected;
    checkbox.disabled = isDownloading;
    item.classList.toggle('is-selected', isSelected);
  });

  selectedCountEl.textContent = `已选 ${selected} / ${total}`;
  downloadBtn.textContent = `打包下载 ZIP（${selected} 张）`;
  downloadBtn.disabled = selected === 0 || isDownloading;
  selectAllBtn.disabled = isDownloading || selected === total;
  invertBtn.disabled = isDownloading || total === 0;
  selectNoneBtn.disabled = isDownloading || selected === 0;

  typeFiltersEl.querySelectorAll('.type-chip').forEach(chip => {
    const group = allImages.filter(image => image.type === chip.dataset.type);
    const selectedInGroup = group.filter(image => selectedUrls.has(image.url)).length;
    const allSelected = group.length > 0 && selectedInGroup === group.length;
    chip.classList.toggle('active', allSelected);
    chip.classList.toggle('partial', selectedInGroup > 0 && !allSelected);
    chip.setAttribute('aria-pressed', String(allSelected));
    chip.disabled = isDownloading;
    chip.title = allSelected ? '取消选择此类型' : '选择此类型全部图片';
  });
}

async function startDownload() {
  await settingsReady;

  const selected = allImages.filter(image => selectedUrls.has(image.url));
  if (!selected.length) {
    statusEl.textContent = '请先选择至少一张图片。';
    return;
  }

  const runSettings = { ...settings };
  const plannedImages = selected.map((image, index) => ({
    image,
    order: index,
    baseName: buildBaseName(image, index, runSettings.namingRule)
  }));

  isDownloading = true;
  fetchBtn.disabled = true;
  syncSelectionUi();
  statusEl.textContent = `正在下载 0 / ${selected.length}...`;

  const failures = [];
  const files = [];
  let done = 0;
  let conversionFailures = 0;

  try {
    await runWithConcurrency(plannedImages, MAX_CONCURRENCY, async planned => {
      try {
        let blob = await fetchImage(planned.image.url);
        if (runSettings.convertToWebp) {
          const converted = await convertBlobToWebp(blob);
          if (converted) {
            blob = converted;
          } else {
            conversionFailures += 1;
          }
        }

        files.push({
          baseName: planned.baseName,
          ext: getFileExtension(planned.image.url, blob.type),
          blob,
          url: planned.image.url,
          order: planned.order
        });
      } catch (err) {
        failures.push({
          url: planned.image.url,
          message: err instanceof Error ? err.message : String(err)
        });
      } finally {
        done += 1;
        statusEl.textContent = `正在下载 ${done} / ${selected.length}，成功 ${files.length} 张...`;
      }
    });

    failures.forEach(failure => {
      console.warn('无法下载图片', failure.url, failure.message);
    });

    if (!files.length) {
      statusEl.textContent = `下载失败：${failures.length} 张图片均无法获取。`;
      return;
    }

    files.sort((a, b) => a.order - b.order);
    const usedNames = new Set();
    if (runSettings.exportUrls) usedNames.add('image-urls.txt');
    files.forEach(file => {
      file.filename = makeUniqueFilename(file.baseName, file.ext, usedNames);
    });

    statusEl.textContent = '正在生成 ZIP...';
    const archives = createArchives(files, runSettings.splitByType);
    const archiveFailures = [];
    let downloadedArchives = 0;

    for (const archive of archives) {
      let zipUrl = null;
      try {
        const zip = new JSZip();
        archive.files.forEach(file => zip.file(file.filename, file.blob));
        if (runSettings.exportUrls) {
          zip.file('image-urls.txt', buildUrlList(archive.files));
        }

        const zipBlob = await zip.generateAsync({ type: 'blob' });
        zipUrl = URL.createObjectURL(zipBlob);
        await chrome.downloads.download({
          url: zipUrl,
          filename: archive.filename,
          saveAs: archives.length === 1
        });
        downloadedArchives += 1;
      } catch (err) {
        archiveFailures.push({
          filename: archive.filename,
          message: err instanceof Error ? err.message : String(err)
        });
      } finally {
        if (zipUrl) {
          setTimeout(() => URL.revokeObjectURL(zipUrl), 60000);
        }
      }
    }

    if (!downloadedArchives) {
      statusEl.textContent = 'ZIP 下载启动失败。';
      return;
    }

    const parts = [`已生成 ${downloadedArchives} 个 ZIP，共 ${files.length} 张图片`];
    if (failures.length) parts.push(`${failures.length} 张图片下载失败`);
    if (conversionFailures) parts.push(`${conversionFailures} 张 WebP 转换失败，已保留原格式`);
    if (archiveFailures.length) parts.push(`${archiveFailures.length} 个 ZIP 下载失败`);
    statusEl.textContent = parts.join('；') + '。';
  } catch (err) {
    statusEl.textContent = '打包失败: ' + err.message;
  } finally {
    isDownloading = false;
    fetchBtn.disabled = false;
    syncSelectionUi();
  }
}

function createArchives(files, splitByType) {
  if (!splitByType) {
    return [{ filename: 'page-images.zip', files }];
  }

  const groups = new Map();
  files.forEach(file => {
    if (!groups.has(file.ext)) groups.set(file.ext, []);
    groups.get(file.ext).push(file);
  });

  return Array.from(groups.entries())
    .sort((a, b) => getTypeSortIndex(a[0]) - getTypeSortIndex(b[0]))
    .map(([type, group]) => ({
      filename: `page-images-${type}.zip`,
      files: group
    }));
}

function getTypeSortIndex(type) {
  const index = TYPE_ORDER.indexOf(type);
  return index === -1 ? TYPE_ORDER.length : index;
}

function buildUrlList(files) {
  return ['文件名\tURL', ...files.map(file => `${file.filename}\t${file.url}`)].join('\r\n');
}

async function fetchImage(url) {
  const options = /^https?:/i.test(url) ? { credentials: 'include' } : {};
  const response = await fetch(url, options);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const blob = await response.blob();
  if (!blob.size) {
    throw new Error('返回空文件');
  }
  return blob;
}

async function loadImageSizes(version, itemsByUrl) {
  const pending = allImages.filter(image => image.bytes === undefined);
  await runWithConcurrency(pending, METADATA_CONCURRENCY, async image => {
    const bytes = await getRemoteFileSize(image.url);
    image.bytes = bytes;
    if (version !== renderVersion) return;
    const item = itemsByUrl.get(image.url);
    if (item) updateImageMeta(image, item);
  });
}

async function getRemoteFileSize(url) {
  if (fileSizeCache.has(url)) return fileSizeCache.get(url);

  let bytes = null;
  if (/^data:/i.test(url)) {
    bytes = estimateDataUrlSize(url);
  } else if (/^https?:/i.test(url)) {
    bytes = await requestImageSize(url, { method: 'HEAD' }, false);
    if (bytes === null) {
      bytes = await requestImageSize(url, {
        method: 'GET',
        headers: { Range: 'bytes=0-0' }
      }, true);
    }
  }

  fileSizeCache.set(url, bytes);
  return bytes;
}

async function requestImageSize(url, options, abortAfterHeaders) {
  const controller = abortAfterHeaders ? new AbortController() : null;
  try {
    const response = await fetch(url, {
      credentials: 'include',
      ...options,
      signal: controller ? controller.signal : undefined
    });
    const contentRange = response.headers.get('content-range');
    const contentLength = response.headers.get('content-length');
    if (controller) controller.abort();

    const rangeMatch = contentRange && contentRange.match(/\/(\d+)$/);
    if (rangeMatch) return Number(rangeMatch[1]);

    if (response.ok && contentLength) {
      const value = Number(contentLength);
      if (Number.isFinite(value) && value > 0) return value;
    }
  } catch (err) {
    return null;
  }
  return null;
}

function estimateDataUrlSize(url) {
  const commaIndex = url.indexOf(',');
  if (commaIndex === -1) return null;

  const header = url.slice(0, commaIndex);
  const body = url.slice(commaIndex + 1);
  if (header.includes(';base64')) {
    const padding = body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor(body.length * 3 / 4) - padding);
  }

  try {
    return new TextEncoder().encode(decodeURIComponent(body)).length;
  } catch (err) {
    return null;
  }
}

function updateImageMeta(image, item) {
  const dimensions = item.querySelector('.img-meta-dims');
  const fileSize = item.querySelector('.img-meta-size');
  if (!dimensions || !fileSize) return;

  dimensions.textContent = image.width && image.height
    ? `${image.width}×${image.height}`
    : '尺寸未知';
  fileSize.textContent = image.bytes === undefined
    ? '大小读取中'
    : image.bytes === null
      ? '大小未知'
      : formatBytes(image.bytes);
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '大小未知';
  if (bytes < 1024) return `${bytes} B`;

  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIndex]}`;
}

function buildBaseName(image, index, namingRule) {
  const sequence = String(index + 1).padStart(3, '0');

  if (namingRule === 'original') {
    const original = getOriginalBaseName(image.url);
    if (original) return original;
  }
  if (namingRule === 'date-sequence') {
    return `${formatDate(new Date())}_${sequence}`;
  }
  return sequence;
}

function getOriginalBaseName(url) {
  if (!/^https?:/i.test(url)) return '';

  try {
    const parsed = new URL(url);
    const segment = parsed.pathname.split('/').filter(Boolean).pop();
    if (!segment) return '';

    let decoded = segment;
    try {
      decoded = decodeURIComponent(segment);
    } catch (err) {
      decoded = segment;
    }
    return sanitizeBaseName(decoded.replace(/\.[a-z0-9]{1,10}$/i, ''));
  } catch (err) {
    return '';
  }
}

function sanitizeBaseName(name) {
  let clean = String(name)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 120);

  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(clean)) {
    clean = `${clean}_`;
  }
  return clean;
}

function makeUniqueFilename(baseName, ext, usedNames) {
  const base = baseName || 'image';
  const extension = String(ext || 'jpg').toLowerCase();
  let name = `${base}.${extension}`;
  let suffix = 2;

  while (usedNames.has(name.toLowerCase())) {
    name = `${base}-${suffix}.${extension}`;
    suffix += 1;
  }
  usedNames.add(name.toLowerCase());
  return name;
}

function formatDate(date) {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

async function convertBlobToWebp(blob) {
  if (blob.type === 'image/webp') return blob;
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
    return null;
  }

  let bitmap = null;
  try {
    bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) return null;

    context.drawImage(bitmap, 0, 0);
    const converted = await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 });
    return converted && converted.type === 'image/webp' ? converted : null;
  } catch (err) {
    return null;
  } finally {
    if (bitmap) bitmap.close();
  }
}

async function runWithConcurrency(items, limit, worker) {
  let cursor = 0;
  const runners = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (cursor < items.length) {
        const index = cursor;
        cursor += 1;
        await worker(items[index], index);
      }
    }
  );
  await Promise.all(runners);
}

async function loadSettings() {
  try {
    const stored = await chrome.storage.sync.get({ settings: DEFAULT_SETTINGS });
    const value = stored && stored.settings ? stored.settings : {};
    settings = {
      exportUrls: Boolean(value.exportUrls),
      splitByType: Boolean(value.splitByType),
      convertToWebp: Boolean(value.convertToWebp),
      namingRule: NAMING_RULES.has(value.namingRule) ? value.namingRule : 'sequence'
    };
  } catch (err) {
    settings = { ...DEFAULT_SETTINGS };
  }
  syncSettingsUi();
}

function syncSettingsUi() {
  exportUrlsInput.checked = settings.exportUrls;
  splitByTypeInput.checked = settings.splitByType;
  convertToWebpInput.checked = settings.convertToWebp;
  namingRuleSelect.value = NAMING_RULES.has(settings.namingRule)
    ? settings.namingRule
    : 'sequence';
}

function updateSetting(key, value) {
  settings = { ...settings, [key]: value };
  try {
    const result = chrome.storage.sync.set({ settings });
    if (result && typeof result.catch === 'function') result.catch(() => {});
  } catch (err) {
    console.warn('保存设置失败', err);
  }
}

function detectImageType(url) {
  if (typeof url !== 'string' || !url) return 'other';

  const dataMatch = url.match(/^data:image\/([a-z0-9.+-]+)/i);
  if (dataMatch) {
    return normalizeImageType(dataMatch[1]);
  }

  try {
    const parsed = new URL(url, location.href);
    const pathMatch = parsed.pathname.match(/\.([a-z0-9]+)$/i);
    if (pathMatch) {
      const type = normalizeImageType(pathMatch[1]);
      if (type !== 'other') return type;
    }

    for (const key of ['format', 'fm', 'ext']) {
      const value = parsed.searchParams.get(key);
      if (!value) continue;
      const type = normalizeImageType(value);
      if (type !== 'other') return type;
    }
  } catch (err) {
    return 'other';
  }

  return 'other';
}

function normalizeImageType(value) {
  const type = String(value || '').toLowerCase().trim().replace(/^\./, '');
  if (type === 'jpeg' || type === 'jpe') return 'jpg';
  if (type === 'tif') return 'tiff';
  return TYPE_ORDER.includes(type) && type !== 'other' ? type : 'other';
}

function getFileExtension(url, mimeType) {
  const mime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (MIME_EXTENSIONS[mime]) return MIME_EXTENSIONS[mime];

  const detected = detectImageType(url);
  return detected === 'other' ? 'jpg' : detected;
}

function collectPageImages() {
  const urls = new Set();

  document.querySelectorAll('img').forEach(img => {
    if (img.src) urls.add(img.src);
    const srcset = img.getAttribute('srcset');
    if (srcset) {
      srcset.split(',').forEach(entry => urls.add(entry.trim().split(' ')[0]));
    }
  });

  document.querySelectorAll('picture source').forEach(source => {
    if (source.srcset) {
      source.srcset.split(',').forEach(entry => urls.add(entry.trim().split(' ')[0]));
    }
  });

  document.querySelectorAll('*').forEach(element => {
    const background = getComputedStyle(element).backgroundImage;
    if (!background || background === 'none') return;

    const matches = background.match(/url\(["']?([^"')]+)["']?\)/g);
    if (!matches) return;

    matches.forEach(match => {
      urls.add(match.replace(/url\(["']?|["']?\)/g, ''));
    });
  });

  return Array.from(urls).filter(Boolean).map(url => {
    try {
      return { url: new URL(url, location.href).href };
    } catch (err) {
      return { url };
    }
  });
}
