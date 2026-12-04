const MENU_ID = 'download-single-image';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: '下载此图片',
      contexts: ['image']
    });
  });
});

chrome.contextMenus.onClicked.addListener(info => {
  if (info.menuItemId !== MENU_ID || !info.srcUrl) return;

  const options = {
    url: info.srcUrl,
    saveAs: false
  };
  const filename = buildFilename(info.srcUrl);
  if (filename) options.filename = filename;

  chrome.downloads.download(options, () => {
    const error = chrome.runtime.lastError;
    if (error) {
      console.warn('下载图片失败:', error.message);
    }
  });
});

function buildFilename(srcUrl) {
  if (!/^https?:/i.test(srcUrl)) return undefined;

  try {
    const parsed = new URL(srcUrl);
    const segment = parsed.pathname.split('/').filter(Boolean).pop();
    if (!segment) return undefined;

    let name = segment;
    try {
      name = decodeURIComponent(name);
    } catch (err) {
      name = segment;
    }

    name = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim();
    if (!name || name.length > 180 || !/\.[a-z0-9]{2,6}$/i.test(name)) {
      return undefined;
    }
    return name;
  } catch (err) {
    return undefined;
  }
}
