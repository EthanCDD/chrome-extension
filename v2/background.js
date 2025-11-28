// 背景脚本 - 处理右键菜单和消息传递
let selectedText = '';

// 插件安装时初始化
chrome.runtime.onInstalled.addListener(() => {
  // 初始化存储
  chrome.storage.local.set({
    pluginEnabled: true,
    selectedMode: 'default'
  });

  // 创建右键菜单项
  createContextMenus();
});

// 创建右键菜单
function createContextMenus() {
  // 清除现有菜单项
  chrome.contextMenus.removeAll(() => {
    // 创建主菜单项
    chrome.contextMenus.create({
      id: 'llm-assistant-main',
      title: '🤖 LLM助手',
      contexts: ['selection']
    });

    // 创建解释子菜单
    chrome.contextMenus.create({
      id: 'llm-explain',
      parentId: 'llm-assistant-main',
      title: '🧠 解释选中文本',
      contexts: ['selection']
    });

    // 创建翻译子菜单
    chrome.contextMenus.create({
      id: 'llm-translate',
      parentId: 'llm-assistant-main',
      title: '🌐 翻译选中文本',
      contexts: ['selection']
    });

    // 创建总结子菜单
    chrome.contextMenus.create({
      id: 'llm-summarize',
      parentId: 'llm-assistant-main',
      title: '📝 总结选中文本',
      contexts: ['selection']
    });

    // 创建提问子菜单
    chrome.contextMenus.create({
      id: 'llm-ask',
      parentId: 'llm-assistant-main',
      title: '❓ 提问选中文本',
      contexts: ['selection']
    });
  });
}

// 检查是否为PDF页面
function isPdfPage(url) {
  return url && (
    url.includes('.pdf') ||
    url.includes('/viewer.html') ||
    url.includes('arxiv.org/pdf/') ||
    url.includes('chrome-extension://') && url.includes('pdf')
  );
}

// 监听右键菜单点击事件
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!info.selectionText) return;

  const action = info.menuItemId.replace('llm-', '');

  // 安全地发送消息到content script处理
  try {
    await chrome.tabs.sendMessage(tab.id, {
      action: 'processText',
      type: action,
      text: info.selectionText
    });
  } catch (error) {
    console.log('发送右键菜单消息失败:', error);
    // 如果发送失败，可能是 content script 未加载，尝试注入
    try {
      // 统一使用 content.js 脚本
      const scriptFile = 'content.js';

      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: [scriptFile]
      });

      // 等待一下再重试
      setTimeout(async () => {
        try {
          await chrome.tabs.sendMessage(tab.id, {
            action: 'processText',
            type: action,
            text: info.selectionText
          });
        } catch (retryError) {
          console.log('重试发送消息也失败:', retryError);
        }
      }, 200);
    } catch (injectionError) {
      console.log('注入 content script 失败:', injectionError);
    }
  }
});

// 监听来自content script的消息
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  try {
    if (request.action === 'updateSelectedText') {
      selectedText = request.text;
      sendResponse({ success: true });
    }
  } catch (error) {
    console.error('处理来自content script的消息时出错:', error);
    sendResponse({ success: false, error: error.message });
  }

  // 返回 true 表示异步响应
  return true;
});

// 监听存储变化，动态更新菜单状态
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'local' && changes.pluginEnabled) {
    const isEnabled = changes.pluginEnabled.newValue;

    // 根据插件状态更新菜单可见性
    if (isEnabled) {
      createContextMenus();
    } else {
      chrome.contextMenus.removeAll();
    }
  }
});