// DOM 元素
const apiUrlInput = document.getElementById('apiUrl');
const apiKeyInput = document.getElementById('apiKey');
const modelNameInput = document.getElementById('modelName');
const toggleApiKeyBtn = document.getElementById('toggleApiKey');
const saveBtn = document.getElementById('saveBtn');
const testBtn = document.getElementById('testBtn');
const resetBtn = document.getElementById('resetBtn');
const statusMessage = document.getElementById('statusMessage');

// 默认配置
const DEFAULT_CONFIG = {
  apiUrl: 'https://api.openai.com/v1/chat/completions',
  apiKey: '',
  modelName: 'gpt-3.5-turbo'
};

// 页面加载时初始化
document.addEventListener('DOMContentLoaded', () => {
  loadSettings();
  bindEvents();
});

// 绑定事件
function bindEvents() {
  // 切换API Key显示/隐藏
  toggleApiKeyBtn.addEventListener('click', toggleApiKeyVisibility);

  // 保存设置
  saveBtn.addEventListener('click', saveSettings);

  // 测试连接
  testBtn.addEventListener('click', testConnection);

  // 重置设置
  resetBtn.addEventListener('click', resetSettings);

  // 输入框变化时清除状态消息
  apiUrlInput.addEventListener('input', clearStatusMessage);
  apiKeyInput.addEventListener('input', clearStatusMessage);
  modelNameInput.addEventListener('input', clearStatusMessage);
}

// 加载设置
function loadSettings() {
  chrome.storage.local.get(['apiUrl', 'apiKey', 'modelName'], (result) => {
    apiUrlInput.value = result.apiUrl || DEFAULT_CONFIG.apiUrl;
    apiKeyInput.value = result.apiKey || DEFAULT_CONFIG.apiKey;
    modelNameInput.value = result.modelName || DEFAULT_CONFIG.modelName;

    if (result.apiUrl || result.apiKey || result.modelName) {
      showStatusMessage('设置已加载', 'info');
    }
  });
}

// 保存设置
function saveSettings() {
  const apiUrl = apiUrlInput.value.trim();
  const apiKey = apiKeyInput.value.trim();
  const modelName = modelNameInput.value.trim();

  // 验证输入
  if (!apiUrl) {
    showStatusMessage('请输入API URL', 'error');
    apiUrlInput.focus();
    return;
  }

  if (!apiKey) {
    showStatusMessage('请输入API Key', 'error');
    apiKeyInput.focus();
    return;
  }

  if (!modelName) {
    showStatusMessage('请输入Model Name', 'error');
    modelNameInput.focus();
    return;
  }

  // 验证URL格式
  try {
    new URL(apiUrl);
  } catch (error) {
    showStatusMessage('请输入有效的URL格式', 'error');
    apiUrlInput.focus();
    return;
  }

  // 显示保存中状态
  saveBtn.disabled = true;
  saveBtn.textContent = '💾 保存中...';
  saveBtn.classList.add('loading');

  // 保存到存储
  chrome.storage.local.set({
    apiUrl: apiUrl,
    apiKey: apiKey,
    modelName: modelName
  }, () => {
    // 恢复按钮状态
    saveBtn.disabled = false;
    saveBtn.textContent = '💾 保存设置';
    saveBtn.classList.remove('loading');

    if (chrome.runtime.lastError) {
      showStatusMessage('保存失败: ' + chrome.runtime.lastError.message, 'error');
    } else {
      showStatusMessage('✅ 设置保存成功！', 'success');

      // 通知background script设置已更新
      chrome.runtime.sendMessage({
        action: 'settingsUpdated',
        apiUrl: apiUrl,
        apiKey: apiKey,
        modelName: modelName
      });
    }
  });
}

// 测试连接
async function testConnection() {
  const apiUrl = apiUrlInput.value.trim();
  const apiKey = apiKeyInput.value.trim();
  const modelName = modelNameInput.value.trim();

  if (!apiUrl || !apiKey || !modelName) {
    showStatusMessage('请先填写完整的API配置信息', 'error');
    return;
  }

  // 显示测试中状态
  testBtn.disabled = true;
  testBtn.textContent = '🔧 测试中...';
  testBtn.classList.add('loading');

  try {
    // 发送测试请求
    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: modelName,
        messages: [
          {
            role: 'user',
            content: 'Hello, this is a connection test.'
          }
        ],
        max_tokens: 10
      })
    });

    if (response.ok) {
      showStatusMessage('🎉 连接测试成功！API配置正确', 'success');
    } else {
      const errorData = await response.json().catch(() => ({}));
      const errorMsg = errorData.error?.message || `HTTP ${response.status}: ${response.statusText}`;
      showStatusMessage(`❌ 连接测试失败: ${errorMsg}`, 'error');
    }
  } catch (error) {
    showStatusMessage(`❌ 连接测试失败: ${error.message}`, 'error');
  } finally {
    // 恢复按钮状态
    testBtn.disabled = false;
    testBtn.textContent = '🔧 测试连接';
    testBtn.classList.remove('loading');
  }
}

// 重置设置
function resetSettings() {
  if (confirm('确定要重置所有设置吗？此操作不可撤销。')) {
    apiUrlInput.value = DEFAULT_CONFIG.apiUrl;
    apiKeyInput.value = DEFAULT_CONFIG.apiKey;
    modelNameInput.value = DEFAULT_CONFIG.modelName;

    // 清除存储
    chrome.storage.local.remove(['apiUrl', 'apiKey', 'modelName'], () => {
      showStatusMessage('🔄 设置已重置为默认值', 'info');

      // 通知background script设置已重置
      chrome.runtime.sendMessage({
        action: 'settingsReset'
      });
    });
  }
}

// 切换API Key显示/隐藏
function toggleApiKeyVisibility() {
  const isPassword = apiKeyInput.type === 'password';
  apiKeyInput.type = isPassword ? 'text' : 'password';
  toggleApiKeyBtn.textContent = isPassword ? '🙈' : '👁️';
}

// 显示状态消息
function showStatusMessage(message, type = 'info') {
  statusMessage.textContent = message;
  statusMessage.className = `status-message ${type}`;

  // 3秒后自动隐藏成功消息
  if (type === 'success') {
    setTimeout(() => {
      statusMessage.style.display = 'none';
    }, 3000);
  }
}

// 清除状态消息
function clearStatusMessage() {
  statusMessage.style.display = 'none';
}

// 监听来自其他页面的消息
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'getSettings') {
    // 返回当前设置
    sendResponse({
      apiUrl: apiUrlInput.value.trim(),
      apiKey: apiKeyInput.value.trim(),
      modelName: modelNameInput.value.trim()
    });
  }
});

// 页面卸载前保存设置（如果有未保存的更改）
window.addEventListener('beforeunload', (event) => {
  const currentApiUrl = apiUrlInput.value.trim();
  const currentApiKey = apiKeyInput.value.trim();
  const currentModelName = modelNameInput.value.trim();

  // 检查是否有未保存的更改
  chrome.storage.local.get(['apiUrl', 'apiKey', 'modelName'], (result) => {
    const savedApiUrl = result.apiUrl || DEFAULT_CONFIG.apiUrl;
    const savedApiKey = result.apiKey || DEFAULT_CONFIG.apiKey;
    const savedModelName = result.modelName || DEFAULT_CONFIG.modelName;

    if (currentApiUrl !== savedApiUrl || currentApiKey !== savedApiKey || currentModelName !== savedModelName) {
      event.preventDefault();
      event.returnValue = '您有未保存的设置更改，确定要离开吗？';
    }
  });
});