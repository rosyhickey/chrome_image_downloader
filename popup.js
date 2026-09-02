const fetchBtn = document.getElementById('fetchBtn');
const downloadBtn = document.getElementById('downloadBtn');
const listEl = document.getElementById('imageList');
const statusEl = document.getElementById('status');

fetchBtn.addEventListener('click', async () => {
  statusEl.textContent = '正在抓取页面图片...';
  listEl.innerHTML = '';
  downloadBtn.style.display = 'none';

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const result = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: collectPageImages
    });
    const images = (result && result[0] && result[0].result) || [];
    if (!images.length) {
      statusEl.textContent = '未找到图片。';
      return;
    }
    statusEl.textContent = `找到 ${images.length} 张图片`;
    renderImages(images);
  } catch (err) {
    statusEl.textContent = '错误: ' + err.message;
  }
});

function renderImages(images) {
  listEl.innerHTML = '';
  images.forEach((img, idx) => {
    const item = document.createElement('div');
    item.className = 'img-item';
    item.innerHTML = `
      <input type="checkbox" data-url="${img.url}" checked>
      <img src="${img.url}" title="${img.url}">
    `;
    listEl.appendChild(item);
  });
  downloadBtn.style.display = 'block';
  downloadBtn.onclick = () => startDownload(images);
}

async function startDownload(allImages) {
  const selected = Array.from(listEl.querySelectorAll('input:checked')).map(i => i.dataset.url);
  if (!selected.length) {
    alert('请选择至少一张图片。');
    return;
  }

  statusEl.textContent = `正在下载 ${selected.length} 张图片...`;
  downloadBtn.disabled = true;

  const zip = new JSZip();
  let count = 0;

  for (const url of selected) {
    try {
      const blob = await fetch(url).then(r => r.blob());
      const ext = (url.match(/\.(jpe?g|png|gif|webp|svg|bmp|ico)(?=$|\?)/i) || [])[1] || 'jpg';
      const filename = `${String(++count).padStart(3,'0')}.${ext}`;
      zip.file(filename, blob);
    } catch (err) {
      console.warn('无法下载', url, err);
    }
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const zipUrl = URL.createObjectURL(zipBlob);

  chrome.downloads.download({
    url: zipUrl,
    filename: 'page-images.zip',
    saveAs: true
  });

  statusEl.textContent = `打包完成，共 ${count} 张图片。`;
  downloadBtn.disabled = false;
}

/** 运行在网页中的函数：收集图片URL */
function collectPageImages() {
  const urls = new Set();

  // img
  document.querySelectorAll('img').forEach(img => {
    if (img.src) urls.add(img.src);
    const srcset = img.getAttribute('srcset');
    if (srcset) {
      srcset.split(',').forEach(s => urls.add(s.trim().split(' ')[0]));
    }
  });

  // picture > source
  document.querySelectorAll('picture source').forEach(src => {
    if (src.srcset) {
      src.srcset.split(',').forEach(s => urls.add(s.trim().split(' ')[0]));
    }
  });

  // CSS background-image
  document.querySelectorAll('*').forEach(el => {
    const bg = getComputedStyle(el).backgroundImage;
    if (bg && bg !== 'none') {
      const matches = bg.match(/url\(["']?([^"')]+)["']?\)/g);
      if (matches) {
        matches.forEach(m => {
          const u = m.replace(/url\(["']?|["']?\)/g, '');
          urls.add(u);
        });
      }
    }
  });

  return Array.from(urls).map(url => {
    try {
      return { url: new URL(url, location.href).href };
    } catch {
      return { url };
    }
  });
}
