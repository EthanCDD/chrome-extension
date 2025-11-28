// DOM 元素
const toggleBtn = document.getElementById('toggleBtn');
const statusText = document.getElementById('status');
const defaultMode = document.getElementById('defaultMode');
const chatMode = document.getElementById('chatMode');
const openChatBtn = document.getElementById('openChatBtn');
const settingsBtn = document.getElementById('settingsBtn');

let isEnabled = false;
let currentMode = 'default';

// 从 storage 加载状态
function loadState() {
  chrome.storage.local.get(['pluginEnabled', 'selectedMode'], (result) => {
    isEnabled = result.pluginEnabled || false;
    currentMode = result.selectedMode || 'default';

    updateUI();
  });
}

// 保存状态到 storage
function saveState() {
  chrome.storage.local.set({
    pluginEnabled: isEnabled,
    selectedMode: currentMode
  }, () => {
    // 向 content script 发送消息更新状态
    sendUpdateMessage();
  });
}

// 安全地向 content script 发送消息，带重试机制
async function sendUpdateMessage() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tabs.length === 0) {
      console.log('没有活动的标签页');
      return;
    }

    const tab = tabs[0];

    // 检查是否是有效的页面
    if (!tab.url?.startsWith('http') && !tab.url?.startsWith('chrome-extension://')) {
      console.log('跳过特殊页面:', tab.url);
      return;
    }

    // 尝试发送消息，带重试机制
    await sendMessageWithRetry(tab.id, {
      action: 'updateState',
      enabled: isEnabled,
      mode: currentMode
    });

  } catch (error) {
    console.log('发送消息过程中出错:', error);
  }
}

// 带重试机制的消息发送
async function sendMessageWithRetry(tabId, message, maxRetries = 3) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      await chrome.tabs.sendMessage(tabId, message);
      console.log('消息发送成功');
      return;
    } catch (error) {
      console.log(`消息发送失败 (尝试 ${i + 1}/${maxRetries}):`, error.message);

      if (i === maxRetries - 1) {
        // 最后一次尝试失败，检查是否需要注入 content script
        if (error.message.includes('Could not establish connection')) {
          await injectContentScriptIfNeeded(tabId);
        }
        throw error;
      }

      // 等待一段时间后重试
      await new Promise(resolve => setTimeout(resolve, 100 * (i + 1)));
    }
  }
}

// 如果需要，注入 content script
async function injectContentScriptIfNeeded(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);

    // 检查是否是 PDF 页面
    const isPDFPage = tab.url.includes('.pdf') ||
                     tab.url.includes('viewer.html') ||
                     tab.url.includes('arxiv.org/pdf/');

    if (isPDFPage) {
      // 注入 PDF content script
      await chrome.scripting.executeScript({
        target: { tabId: tabId },
        files: ['content-pdf.js']
      });
      console.log('PDF content script 注入成功');
    } else {
      // 注入普通 content script
      await chrome.scripting.executeScript({
        target: { tabId: tabId },
        files: ['content.js']
      });
      console.log('普通 content script 注入成功');
    }

    // 注入后等待一下再发送消息
    await new Promise(resolve => setTimeout(resolve, 200));

    // 重新发送消息
    await chrome.tabs.sendMessage(tabId, {
      action: 'updateState',
      enabled: isEnabled,
      mode: currentMode
    });

  } catch (injectionError) {
    console.log('Content script 注入失败:', injectionError);
  }
}

// 更新 UI 显示
function updateUI() {
  if (isEnabled) {
    toggleBtn.textContent = '禁用插件';
    statusText.textContent = `当前模式: ${currentMode === 'default' ? '默认' : '对话'}`;
  } else {
    toggleBtn.textContent = '启用插件';
    statusText.textContent = '插件已关闭';
  }

  defaultMode.checked = currentMode === 'default';
  chatMode.checked = currentMode === 'chat';
  openChatBtn.style.display = (isEnabled && currentMode === 'chat') ? 'block' : 'none';
}

// 切换启用/禁用
toggleBtn.addEventListener('click', () => {
  isEnabled = !isEnabled;
  saveState();
  updateUI();
});

// 模式选择
defaultMode.addEventListener('change', () => {
  if (defaultMode.checked) {
    currentMode = 'default';
    openChatBtn.style.display = 'none';
    saveState();
  }
});

chatMode.addEventListener('change', () => {
  if (chatMode.checked) {
    currentMode = 'chat';
    if (isEnabled) openChatBtn.style.display = 'block';
    saveState();
  }
});

// 打开对话窗口
openChatBtn.addEventListener('click', () => {
  try {
    chrome.tabs.create({ url: chrome.runtime.getURL('dialog.html') });
  } catch (error) {
    console.error('打开对话框失败:', error);
    alert('无法打开对话窗口，请检查扩展是否正确安装');
  }
});

// 打开设置页面
settingsBtn.addEventListener('click', () => {
  try {
    chrome.tabs.create({ url: chrome.runtime.getURL('settings.html') });
  } catch (error) {
    console.error('打开设置页面失败:', error);
    alert('无法打开设置页面，请检查扩展是否正确安装');
  }
});

// 初始化
loadState();