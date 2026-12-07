// Klik ikon ekstensi -> buka panel samping
chrome.runtime.onInstalled.addListener(async (details) => {
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch (e) { console.warn(e); }

  chrome.contextMenus.create({
    id: "sg-keyword",
    title: "Generate dengan SosmedGen AI: \"%s\"",
    contexts: ["selection"]
  });

  if (details.reason === "install") {
    chrome.runtime.openOptionsPage();
  }
});

chrome.runtime.onStartup.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});

// Blok teks di halaman -> jadikan kata kunci
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "sg-keyword") return;
  await chrome.storage.local.set({ pendingKeyword: info.selectionText || "" });
  try { await chrome.sidePanel.open({ windowId: tab.windowId }); } catch (e) { console.warn(e); }
});
