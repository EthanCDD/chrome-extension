// PDF页面专用内容脚本 - 处理pdf中的文本选择和右键菜单
(function() {
    'use strict';

    let isEnabled = false;
    let currentMode = 'default';
    let mathJaxLoaded = false;
    let mathRenderQueue = new Map(); // 渲染队列，避免重复渲染

    // 初始化状态
    chrome.storage.local.get(['pluginEnabled', 'selectedMode'], (result) => {
        isEnabled = result.pluginEnabled !== false;
        currentMode = result.selectedMode || 'default';
        console.log('PDF Content script initialised', { isEnabled, currentMode });
    });

    // 监听存储变化
    chrome.storage.onChanged.addListener((changes, namespace) => {
        if (namespace === 'local') {
            if (changes.pluginEnabled) {
                isEnabled = changes.pluginEnabled.newValue;
            }
            if (changes.selectedMode) {
                currentMode = changes.selectedMode.newValue;
            }
        }
    });

    // 监听来自background script消息
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        try {
            if (request.action === 'processText') {
                console.log('收到processText消息：', request);
                handleTextProcessing(request.type, request.text);
                sendResponse({ success: true });
            } else if (request.action === 'updateState') {
                isEnabled = request.enabled;
                currentMode = request.mode;
                sendResponse({ success: true });
            }
        } catch (error) {
            console.error('处理消息时出错：', error);
            sendResponse({ success: false, error: error.message });
        }
        return true;
    });

    // 监听来自 ask-dialog.html 的消息
    window.addEventListener('message', (event) => {
        if (event.data.action === 'askQuestionWithLLM') {
            handleAskQuestionFromDialog(event.data.selectedText, event.data.question, event.source);
        } else if (event.data.action === 'closeAskDialog') {
            const iframe = document.querySelector('iframe[src*="ask-dialog.html"]');
            if (iframe) {
                iframe.remove();
            }
        }
    });

    // 数学公式预处理 - 将常见符号转换为更直观的LaTeX
    function preprocessMathFormulas(text) {
      return text
        // 处理根号
        .replace(/√\(([^)]+)\)/g, '\\sqrt{$1}')
        .replace(/√([a-zA-Z0-9]+)/g, '\\sqrt{$1}')
        .replace(/√/g, '\\sqrt{}')
        // 处理分数
        .replace(/(\d+)\/(\d+)/g, '\\frac{$1}{$2}')
        .replace(/\(([^)]+)\)\/\(([^)]+)\)/g, '\\frac{$1}{$2}')
        // 处理上标下标
        .replace(/\^(\d+)/g, '^{$1}')
        .replace(/_(\d+)/g, '_{$1}')
        .replace(/\^(\([^)]+\))/g, '^{$1}')
        .replace(/_(\([^)]+\))/g, '_{$1}')
        // 处理希腊字母
        .replace(/α/g, '\\alpha')
        .replace(/β/g, '\\beta')
        .replace(/γ/g, '\\gamma')
        .replace(/δ/g, '\\delta')
        .replace(/Δ/g, '\\Delta')
        .replace(/θ/g, '\\theta')
        .replace(/Θ/g, '\\Theta')
        .replace(/λ/g, '\\lambda')
        .replace(/Λ/g, '\\Lambda')
        .replace(/μ/g, '\\mu')
        .replace(/π/g, '\\pi')
        .replace(/Π/g, '\\Pi')
        .replace(/ρ/g, '\\rho')
        .replace(/σ/g, '\\sigma')
        .replace(/Σ/g, '\\Sigma')
        .replace(/τ/g, '\\tau')
        .replace(/φ/g, '\\phi')
        .replace(/Φ/g, '\\Phi')
        .replace(/χ/g, '\\chi')
        .replace(/ψ/g, '\\psi')
        .replace(/Ψ/g, '\\Psi')
        .replace(/ω/g, '\\omega')
        .replace(/Ω/g, '\\Omega')
        // 处理数学符号
        .replace(/∞/g, '\\infty')
        .replace(/∫/g, '\\int')
        .replace(/∑/g, '\\sum')
        .replace(/∏/g, '\\prod')
        .replace(/∂/g, '\\partial')
        .replace(/∇/g, '\\nabla')
        // 处理不等号和关系符号
        .replace(/≤/g, '\\leq')
        .replace(/≥/g, '\\geq')
        .replace(/≠/g, '\\neq')
        .replace(/≈/g, '\\approx')
        .replace(/≡/g, '\\equiv')
        .replace(/∈/g, '\\in')
        .replace(/∉/g, '\\notin')
        .replace(/⊂/g, '\\subset')
        .replace(/⊃/g, '\\supset')
        .replace(/⊆/g, '\\subseteq')
        .replace(/⊇/g, '\\supseteq')
        .replace(/∪/g, '\\cup')
        .replace(/∩/g, '\\cap')
        // 处理箭头
        .replace(/→/g, '\\rightarrow')
        .replace(/←/g, '\\leftarrow')
        .replace(/↔/g, '\\leftrightarrow')
        .replace(/⇒/g, '\\Rightarrow')
        .replace(/⇐/g, '\\Leftarrow')
        .replace(/⇔/g, '\\Leftrightarrow')
        // 处理其他符号
        .replace(/±/g, '\\pm')
        .replace(/∓/g, '\\mp')
        .replace(/×/g, '\\times')
        .replace(/÷/g, '\\div')
        .replace(/∘/g, '\\circ')
        .replace(/°/g, '^\\circ')
        .replace(/∠/g, '\\angle')
        .replace(/⊥/g, '\\perp')
        .replace(/∥/g, '\\parallel');
    }

    // MathJax 加载和配置 - 优化版
    async function loadMathJax() {
      if (mathJaxLoaded || window.MathJax) {
        mathJaxLoaded = true;
        return Promise.resolve();
      }

      if (document.querySelector('#mathjax-script')) {
        return new Promise((resolve, reject) => {
          const timeout = setTimeout(() => {
            reject(new Error('MathJax加载超时'));
          }, 10000); // 10秒超时

          const checkMathJax = () => {
            if (window.MathJax && window.MathJax.typesetPromise && window.MathJax.startup.promise) {
              clearTimeout(timeout);
              mathJaxLoaded = true;
              resolve();
            } else {
              setTimeout(checkMathJax, 100);
            }
          };
          checkMathJax();
        });
      }

      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error('MathJax脚本加载超时'));
        }, 15000); // 15秒超时

        window.MathJax = {
          tex: {
            inlineMath: [['\\(', '\\)'], ['$', '$']],
            displayMath: [['\\[', '\\]'], ['$$', '$$']],
            processEscapes: true,
            processEnvironments: true,
            packages: {'[+]': ['ams', 'newcommand', 'configmacros', 'color', 'boldsymbol', 'unicode']},
            macros: {
              'R': '\\mathbb{R}',
              'N': '\\mathbb{N}',
              'Z': '\\mathbb{Z}',
              'Q': '\\mathbb{Q}',
              'C': '\\mathbb{C}',
              'vec': ['\\overrightarrow{#1}', 1],
              'norm': ['\\left\\|#1\\right\\|', 1],
              'abs': ['\\left|#1\\right|', 1],
              'floor': ['\\left\\lfloor#1\\right\\rfloor', 1],
              'ceil': ['\\left\\lceil#1\\right\\rceil', 1]
            }
          },
          svg: {
            fontCache: 'global',
            displayAlign: 'center',
            scale: 1.2,
            minScale: 0.8,
            mtextInheritFont: true
          },
          options: {
            skipHtmlTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code'],
            processHtmlClass: 'llm-markdown|streaming-content',
            ignoreHtmlClass: 'tex2jax_ignore'
          },
          startup: {
            ready() {
              console.log('MathJax 启动完成');
              MathJax.startup.defaultReady();
              mathJaxLoaded = true;
              clearTimeout(timeout);
              resolve();
            },
            typeset: false
          }
        };

        const script = document.createElement('script');
        script.id = 'mathjax-script';
        script.src = 'https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-svg.js';
        script.async = true;
        script.onerror = () => {
          clearTimeout(timeout);
          reject(new Error('MathJax脚本加载失败'));
        };
        document.head.appendChild(script);
      });
    }

    // 渲染数学公式 - 完全重写的安全版本
    async function renderMath(element, options = {}) {
      if (!element) {
        console.warn('renderMath: 元素为空');
        return false;
      }

      const elementId = element.id || `math-element-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      if (!element.id) element.id = elementId;

      // 检查是否已在渲染队列中
      if (mathRenderQueue.has(elementId)) {
        console.log(`MathJax渲染已在队列中: ${elementId}`);
        return mathRenderQueue.get(elementId);
      }

      // 检查是否正在渲染
      if (element.hasAttribute('data-math-rendering')) {
        console.log('MathJax正在渲染中，跳过重复渲染');
        return false;
      }

      const renderPromise = (async () => {
        try {
          // 标记为渲染中
          element.setAttribute('data-math-rendering', 'true');

          // 加载MathJax
          await loadMathJax();

          if (!window.MathJax || !window.MathJax.typesetPromise) {
            throw new Error('MathJax未正确加载');
          }

          // 清除之前的渲染结果
          const mathElements = element.querySelectorAll('mjx-container');
          mathElements.forEach(el => el.remove());

          // 确保MathJax完全准备就绪
          await Promise.race([
            window.MathJax.startup.promise,
            new Promise((_, reject) => setTimeout(() => reject(new Error('MathJax启动超时')), 5000))
          ]);

          // 渲染数学公式 - 添加超时和重试机制
          const renderWithTimeout = (element, timeout = 8000) => {
            return Promise.race([
              window.MathJax.typesetPromise([element]),
              new Promise((_, reject) =>
                setTimeout(() => reject(new Error('MathJax渲染超时')), timeout)
              )
            ]);
          };

          let retryCount = 0;
          const maxRetries = 2;

          while (retryCount <= maxRetries) {
            try {
              await renderWithTimeout(element);
              break;
            } catch (err) {
              retryCount++;
              console.warn(`MathJax渲染重试 ${retryCount}/${maxRetries}:`, err.message);

              if (retryCount > maxRetries) {
                console.error('MathJax渲染最终失败，跳过渲染');
                return false;
              }

              // 等待后重试
              await new Promise(resolve => setTimeout(resolve, 200));
            }
          }

          // 添加交互功能
          addMathInteractions(element);

          element.setAttribute('data-math-rendered', 'true');
          console.log(`数学公式渲染完成: ${elementId}`);
          return true;

        } catch (err) {
          console.error('数学公式渲染失败:', err.message);
          return false;
        } finally {
          // 清理状态
          element.removeAttribute('data-math-rendering');
          mathRenderQueue.delete(elementId);
        }
      })();

      // 添加到渲染队列
      mathRenderQueue.set(elementId, renderPromise);
      return renderPromise;
    }

    // 添加数学公式交互功能
    function addMathInteractions(element) {
      const mathContainers = element.querySelectorAll('mjx-container');
      mathContainers.forEach(container => {
        container.style.cursor = 'pointer';
        container.title = '点击复制LaTeX代码';

        const mathElement = container.querySelector('mjx-math');
        if (mathElement) {
          const latex = mathElement.getAttribute('alttext') || container.textContent;
          container.setAttribute('data-latex', latex);

          // 移除旧的事件监听器
          const oldHandler = container._clickHandler;
          if (oldHandler) {
            container.removeEventListener('click', oldHandler);
          }

          // 添加新的事件监听器
          const clickHandler = async () => {
            try {
              await navigator.clipboard.writeText(latex);
              showCopyToast('LaTeX代码已复制');
            } catch (err) {
              console.error('复制失败:', err);
            }
          };

          container._clickHandler = clickHandler;
          container.addEventListener('click', clickHandler);
        }
      });
    }

    // 显示复制成功提示
    function showCopyToast(message) {
      const toast = document.createElement('div');
      toast.textContent = message;
      toast.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: #28a745;
        color: white;
        padding: 8px 16px;
        border-radius: 4px;
        font-size: 14px;
        z-index: 2147483647;
        animation: fadeInOut 2s ease-in-out;
      `;

      if (!document.querySelector('#toast-styles')) {
        const style = document.createElement('style');
        style.id = 'toast-styles';
        style.textContent = `
          @keyframes fadeInOut {
            0% { opacity: 0; transform: translateY(-10px); }
            20%, 80% { opacity: 1; transform: translateY(0); }
            100% { opacity: 0; transform: translateY(-10px); }
          }
        `;
        document.head.appendChild(style);
      }

      document.body.appendChild(toast);
      setTimeout(() => toast.remove(), 2000);
    }

    // Markdown 解析函数
    function parseMarkdown(text) {
      if (!text) return '';

      text = preprocessMathFormulas(text);

      const mathBlocks = [];
      const mathInlines = [];

      let result = text
        .replace(/\$\$([\s\S]*?)\$\$/g, (match, content) => {
          const index = mathBlocks.length;
          mathBlocks.push(content.trim());
          return `__MATH_BLOCK_${index}__`;
        })
        .replace(/\\\[([\s\S]*?)\\\]/g, (match, content) => {
          const index = mathBlocks.length;
          mathBlocks.push(content.trim());
          return `__MATH_BLOCK_${index}__`;
        })
        .replace(/(?<!\$)\$([^$\n]+)\$(?!\$)/g, (match, content) => {
          const index = mathInlines.length;
          mathInlines.push(content.trim());
          return `__MATH_INLINE_${index}__`;
        })
        .replace(/\\\(([^)]*?)\\\)/g, (match, content) => {
          const index = mathInlines.length;
          mathInlines.push(content.trim());
          return `__MATH_INLINE_${index}__`;
        })
        .replace(/```(\w+)?\n?([\s\S]*?)```/g, '<pre><code class="language-$1">$2</code></pre>')
        .replace(/`([^`\n]+)`/g, '<code>$1</code>')
        .replace(/^### (.*$)/gm, '<h3>$1</h3>')
        .replace(/^## (.*$)/gm, '<h2>$1</h2>')
        .replace(/^# (.*$)/gm, '<h1>$1</h1>')
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '<em>$1</em>')
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a >')
        .replace(/^> (.*$)/gm, '<blockquote>$1</blockquote>');

      // 处理列表
      const lines = result.split('\n');
      const processedLines = [];
      let inList = false;
      let listType = null;

      for (const line of lines) {
        const trimmedLine = line.trim();

        if (trimmedLine.match(/^[\*\-\+] /)) {
          if (!inList || listType !== 'ul') {
            if (inList && listType === 'ol') {
              processedLines.push('</ol>');
            }
            if (!inList || listType !== 'ul') {
              processedLines.push('<ul>');
            }
            inList = true;
            listType = 'ul';
          }
          processedLines.push(`<li>${trimmedLine.substring(2)}</li>`);
        } else if (trimmedLine.match(/^\d+\. /)) {
          if (!inList || listType !== 'ol') {
            if (inList && listType === 'ul') {
              processedLines.push('</ul>');
            }
            if (!inList || listType !== 'ol') {
              processedLines.push('<ol>');
            }
            inList = true;
            listType = 'ol';
          }
          const match = trimmedLine.match(/^\d+\. (.*)$/);
          processedLines.push(`<li>${match[1]}</li>`);
        } else {
          if (inList) {
            processedLines.push(listType === 'ul' ? '</ul>' : '</ol>');
            inList = false;
            listType = null;
          }
          processedLines.push(trimmedLine === '' ? '<br>' : line);
        }
      }

      if (inList) {
        processedLines.push(listType === 'ul' ? '</ul>' : '</ol>');
      }

      result = processedLines.join('\n')
        .replace(/\n(?!<[\/]?(?:ul|ol|li|h[1-6]|pre|code|br))/g, '<br>')
        .replace(/<br>\s*<br>/g, '<br><br>');

      result = result
        .replace(/__MATH_BLOCK_(\d+)__/g, (match, index) => {
          return `<div class="math-block">\\[${mathBlocks[index]}\\]</div>`;
        })
        .replace(/__MATH_INLINE_(\d+)__/g, (match, index) => {
          return `<span class="math-inline">\\(${mathInlines[index]}\\)</span>`;
        });

      return result;
    }

    // 添加样式
    function addStyles() {
      if (document.querySelector('#llm-styles')) return;

      const style = document.createElement('style');
      style.id = 'llm-styles';
      style.textContent = `
        .llm-overlay {
          position: fixed !important;
          top: 0 !important;
          left: 0 !important;
          width: 100vw !important;
          height: 100vh !important;
          background: rgba(0, 0, 0, 0.5) !important;
          z-index: 2147483646 !important;
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
        }

        .llm-dialog {
          background: white !important;
          border-radius: 12px !important;
          box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3) !important;
          max-width: 90vw !important;
          max-height: 90vh !important;
          width: 700px !important;
          overflow: hidden !important;
          animation: llm-appear 0.3s ease-out !important;
        }

        @keyframes llm-appear {
          from { opacity: 0; transform: scale(0.8); }
          to { opacity: 1; transform: scale(1); }
        }

        .llm-markdown .math-block {
          margin: 24px 0 !important;
          padding: 20px !important;
          background: #f8f9fa !important;
          border: 1px solid #e1e4e8 !important;
          border-radius: 8px !important;
          text-align: center !important;
          overflow-x: auto !important;
          font-size: 1.1em !important;
          transition: background-color 0.2s ease !important;
        }

        .llm-markdown .math-block:hover {
          background: #e9ecef !important;
        }

        .llm-markdown .math-inline {
          margin: 0 4px !important;
          padding: 4px 8px !important;
          background: #f6f8fa !important;
          border-radius: 4px !important;
          display: inline-block !important;
          vertical-align: middle !important;
          transition: background-color 0.2s ease !important;
        }

        .llm-markdown .math-inline:hover {
          background: #e1e4e8 !important;
        }

        .llm-markdown mjx-container {
          opacity: 1 !important;
          font-size: 1.1em !important;
          transition: transform 0.2s ease !important;
        }

        .llm-markdown mjx-container:hover {
          transform: scale(1.05) !important;
        }

        .llm-markdown mjx-container[display="true"] {
          display: block !important;
          text-align: center !important;
          margin: 1.5em 0 !important;
          font-size: 1.2em !important;
        }

        .math-block mjx-container {
          display: block !important;
          text-align: center !important;
        }

        .math-inline mjx-container {
          display: inline !important;
        }

        .llm-markdown h1, .llm-markdown h2, .llm-markdown h3 {
          margin: 20px 0 12px 0 !important;
          font-weight: 600 !important;
          color: #333 !important;
        }

        .llm-markdown h1 {
          font-size: 24px !important;
          border-bottom: 2px solid #e1e4e8 !important;
          padding-bottom: 8px !important;
        }

        .llm-markdown h2 {
          font-size: 20px !important;
        }

        .llm-markdown h3 {
          font-size: 18px !important;
        }

        .llm-markdown code {
          background: #f1f3f4 !important;
          padding: 2px 6px !important;
          border-radius: 4px !important;
          font-family: 'SF Mono', Monaco, 'Cascadia Code', 'Roboto Mono', Consolas, 'Courier New', monospace !important;
          color: #d73a49 !important;
          font-size: 0.9em !important;
        }

        .llm-markdown pre {
          background: #f6f8fa !important;
          border: 1px solid #e1e4e8 !important;
          border-radius: 8px !important;
          padding: 16px !important;
          margin: 16px 0 !important;
          overflow-x: auto !important;
          font-family: 'SF Mono', Monaco, 'Cascadia Code', 'Roboto Mono', Consolas, 'Courier New', monospace !important;
        }

        .llm-markdown pre code {
          background: none !important;
          padding: 0 !important;
          color: #333 !important;
        }

        .llm-markdown blockquote {
          border-left: 4px solid #0366d6 !important;
          padding: 0 16px !important;
          color: #6a737d !important;
          margin: 16px 0 !important;
          font-style: italic !important;
        }

        .llm-markdown ul, .llm-markdown ol {
          padding-left: 24px !important;
          margin: 12px 0 !important;
        }

        .llm-markdown li {
          margin: 4px 0 !important;
          line-height: 1.6 !important;
        }

        .llm-markdown a {
          color: #0366d6 !important;
          text-decoration: none !important;
          border-bottom: 1px solid transparent !important;
          transition: border-color 0.2s ease !important;
        }

        .llm-markdown a:hover {
          border-bottom-color: #0366d6 !important;
        }

        .streaming-content {
          position: relative !important;
        }

        .cursor {
          display: inline-block;
          background-color: #333;
          width: 2px;
          height: 1em;
          animation: blink 1s infinite;
          margin-left: 2px;
        }

        @keyframes blink {
          0%, 50% { opacity: 1; }
          51%, 100% { opacity: 0; }
        }

        .math-tooltip {
          position: absolute;
          background: rgba(0, 0, 0, 0.8);
          color: white;
          padding: 4px 8px;
          border-radius: 4px;
          font-size: 12px;
          pointer-events: none;
          z-index: 1000;
          opacity: 0;
          transition: opacity 0.2s ease;
        }

        .math-tooltip.show {
          opacity: 1;
        }
      `;
      document.head.appendChild(style);
    }

    // 创建对话框
    function createDialog(title, content) {
      const overlay = document.createElement('div');
      overlay.className = 'llm-overlay';

      const dialog = document.createElement('div');
      dialog.className = 'llm-dialog';

      dialog.innerHTML = `
        <div style="display: flex; flex-direction: column; height: 100%; max-height: 85vh;">
          <div style="padding: 20px 24px; border-bottom: 1px solid #eee; display: flex; justify-content: space-between; align-items: center; flex-shrink: 0;">
            <h3 style="margin: 0; font-size: 18px; font-weight: 600; color: #333 !important;">${title}</h3>
            <button class="llm-header-close-btn" style="background: none; border: none; font-size: 24px; cursor: pointer; color: #999; padding: 0; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; border-radius: 6px; transition: all 0.2s;">×</button>
          </div>
          <div style="flex: 1; overflow-y: auto; padding: 24px;">
            ${content}
          </div>
          <div style="padding: 20px 24px; border-top: 1px solid #eee; display: flex; justify-content: flex-end; gap: 12px; flex-shrink: 0;">
            <button class="llm-copy-btn" style="background: #0366d6; color: white; border: none; padding: 10px 20px; border-radius: 6px; cursor: pointer; font-size: 14px; font-weight: 500; transition: all 0.2s;">复制结果</button>
            <button class="llm-close-btn" style="background: #6c757d; color: white; border: none; padding: 10px 20px; border-radius: 6px; cursor: pointer; font-size: 14px; font-weight: 500; transition: all 0.2s;">关闭</button>
          </div>
        </div>
      `;

      overlay.appendChild(dialog);
      return { overlay, dialog };
    }

    // 流式更新对话框 - 优化版
    function updateStreamingDialog(content) {
      const streamingContent = document.querySelector('.streaming-content');
      if (!streamingContent) return;

      const parsedContent = parseMarkdown(content);
      streamingContent.innerHTML = parsedContent + '<span class="cursor"></span>';

      // 使用防抖渲染数学公式，增加延迟时间
      clearTimeout(window.mathRenderTimeout);
      window.mathRenderTimeout = setTimeout(async () => {
        try {
          await renderMath(streamingContent);
        } catch (err) {
          console.error('流式渲染数学公式失败:', err);
        }
      }, 500); // 增加到500ms

      streamingContent.scrollTop = streamingContent.scrollHeight;
    }

    // 显示流式对话框
    function showStreamingDialog(type, originalText) {
      removeExistingDialog();
      addStyles();

      const typeNames = {
        'explain': '解释',
        'translate': '翻译',
        'summarize': '总结'
      };
      const typeName = typeNames[type] || '处理';

      const content = `
        <div style="margin-bottom: 24px;">
          <div style="font-weight: 600; margin-bottom: 8px; color: #555 !important; font-size: 14px;">原文:</div>
          <div style="background: #f8f9fa; padding: 16px; border-radius: 8px; font-size: 14px; line-height: 1.5; max-height: 120px; overflow-y: auto; border: 1px solid #e9ecef; color: #333 !important;">${escapeHtml(originalText)}</div>
        </div>
        <div>
          <div style="font-weight: 600; margin-bottom: 8px; color: #555 !important; font-size: 14px;">${typeName}结果:</div>
          <div class="llm-markdown streaming-content" style="background: #fff; padding: 20px; border: 1px solid #ddd; border-radius: 8px; line-height: 1.6; color: #333 !important; font-size: 14px; min-height: 100px;">
            <div style="color: #666;">🤖 AI正在思考中...</div>
          </div>
        </div>
      `;

      const { overlay, dialog } = createDialog(`🤖 ${typeName}结果`, content);

      // 绑定事件
      const closeButtons = dialog.querySelectorAll('.llm-close-btn');
      const headerCloseBtn = dialog.querySelector('.llm-header-close-btn');

      closeButtons.forEach(btn => {
        btn.addEventListener('click', removeExistingDialog);
        btn.addEventListener('mouseenter', () => {
          btn.style.background = '#5a6268';
        });
        btn.addEventListener('mouseleave', () => {
          btn.style.background = '#6c757d';
        });
      });

      if (headerCloseBtn) {
        headerCloseBtn.addEventListener('click', removeExistingDialog);
        headerCloseBtn.addEventListener('mouseenter', () => {
          headerCloseBtn.style.background = '#f5f5f5';
        });
        headerCloseBtn.addEventListener('mouseleave', () => {
          headerCloseBtn.style.background = 'none';
        });
      }

      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
          removeExistingDialog();
        }
      });

      document.documentElement.appendChild(overlay);
    }

    // 显示完成状态
    function showStreamingComplete() {
      const cursor = document.querySelector('.cursor');
      if (cursor) cursor.remove();

      const copyButton = document.querySelector('.llm-copy-btn');
      if (copyButton) {
        copyButton.addEventListener('click', async () => {
          try {
            const content = document.querySelector('.streaming-content');
            const textContent = content.textContent.replace('🤖 AI正在思考中...', '').trim();
            await navigator.clipboard.writeText(textContent);

            const originalText = copyButton.textContent;
            copyButton.textContent = '已复制!';
            copyButton.style.background = '#28a745';
            setTimeout(() => {
              copyButton.textContent = originalText;
              copyButton.style.background = '#0366d6';
            }, 2000);
          } catch (err) {
            console.error('复制失败:', err);
            showCopyToast('复制失败，请手动复制');
          }
        });

        copyButton.addEventListener('mouseenter', () => {
          if (copyButton.textContent === '复制结果') {
            copyButton.style.background = '#0256cc';
          }
        });

        copyButton.addEventListener('mouseleave', () => {
          if (copyButton.textContent === '复制结果') {
            copyButton.style.background = '#0366d6';
          }
        });
      }

      // 最终渲染数学公式 - 使用安全的异步调用
      const streamingContent = document.querySelector('.streaming-content');
      if (streamingContent) {
        clearTimeout(window.mathRenderTimeout);
        streamingContent.removeAttribute('data-math-rendered');

        // 不阻塞主线程
        renderMath(streamingContent).then((success) => {
          if (success) {
            console.log('最终数学公式渲染完成');
          } else {
            console.log('数学公式渲染跳过或失败');
          }
        }).catch(err => {
          console.error('最终数学公式渲染异常:', err);
        });
      }
    }


    // 显示提问对话框
    function showAskDialog(selectedText) {
      removeExistingDialog();
      addStyles();

      const content = `
        <div style="margin-bottom: 16px;">
          <div style="font-weight: 600; margin-bottom: 8px; color: #555 !important; font-size: 14px;">选中文本:</div>
          <div style="background: #f3f4f6; border: 1px solid #d1d5db; border-radius: 6px; padding: 12px; font-size: 14px; color: #374151 !important; max-height: 100px; overflow-y: auto; line-height: 1.5;">${escapeHtml(selectedText)}</div>
        </div>
        <div style="margin-bottom: 16px;">
          <label style="display: block; margin-bottom: 6px; font-size: 14px; font-weight: 500; color: #374151 !important;">请输入您的问题:</label>
          <textarea id="llm-question-input" style="width: 100%; min-height: 80px; padding: 12px; border: 2px solid #d1d5db; border-radius: 8px; font-size: 14px; font-family: inherit; resize: vertical; outline: none; transition: border-color 0.2s; box-sizing: border-box; color: #333 !important;" placeholder="例如：这段文字是什么意思？请详细解释一下这个概念..." autofocus></textarea>
        </div>
        <div id="llm-response-container" style="margin-top: 16px; border: 1px solid #e5e7eb; border-radius: 8px; background: #f9fafb; max-height: 400px; overflow-y: auto; display: none;">
          <div style="padding: 12px 16px; border-bottom: 1px solid #e5e7eb; background: white; font-weight: 500; color: #374151 !important;">🤖 AI 回复</div>
          <div id="llm-response-content" class="llm-markdown" style="padding: 16px; line-height: 1.6; color: #374151 !important; font-size: 14px;"></div>
        </div>
      `;

      const { overlay, dialog } = createDialog('❓ 提问选中文本', content);

      const buttonContainer = dialog.querySelector('.llm-copy-btn').parentElement;
      buttonContainer.innerHTML = `
        <button class="llm-cancel-btn" style="background: #f3f4f6; color: #374151; border: none; padding: 10px 20px; border-radius: 6px; cursor: pointer; font-size: 14px; font-weight: 500; transition: all 0.2s;">取消</button>
        <button id="llm-ask-btn" style="background: #0366d6; color: white; border: none; padding: 10px 20px; border-radius: 6px; cursor: pointer; font-size: 14px; font-weight: 500; transition: all 0.2s; min-width: 80px;">提问</button>
      `;

      const cancelBtn = dialog.querySelector('.llm-cancel-btn');
      const askBtn = dialog.querySelector('#llm-ask-btn');
      const questionInput = dialog.querySelector('#llm-question-input');
      const headerCloseBtn = dialog.querySelector('.llm-header-close-btn');

      cancelBtn.addEventListener('click', removeExistingDialog);
      askBtn.addEventListener('click', () => handleAskQuestion(selectedText, questionInput, askBtn));

      if (headerCloseBtn) {
        headerCloseBtn.addEventListener('click', removeExistingDialog);
        headerCloseBtn.addEventListener('mouseenter', () => {
          headerCloseBtn.style.background = '#f5f5f5';
        });
        headerCloseBtn.addEventListener('mouseleave', () => {
          headerCloseBtn.style.background = 'none';
        });
      }

      questionInput.addEventListener('focus', () => {
        questionInput.style.borderColor = '#0366d6';
      });
      questionInput.addEventListener('blur', () => {
        questionInput.style.borderColor = '#d1d5db';
      });

      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
          removeExistingDialog();
        }
      });

      document.documentElement.appendChild(overlay);
      setTimeout(() => questionInput.focus(), 100);
    }

    // 处理来自 ask-dialog.html 的提问请求
    async function handleAskQuestionFromDialog(selectedText, question, dialogWindow) {
      try {
        const prompt = `基于以下选中的文本内容回答问题：

  选中文本：
  ${selectedText}

  用户问题：
  ${question}

  请提供详细、准确的回答，使用Markdown格式，数学公式请使用LaTeX语法。如果涉及数学概念，请用适当的数学符号和公式来解释。`;

        let accumulatedResponse = '';

        await callLLMAPI(prompt, (chunk, accumulated) => {
          accumulatedResponse = accumulated;
          dialogWindow.postMessage({
            action: 'streamResponse',
            content: accumulated
          }, '*');
        });

        dialogWindow.postMessage({
          action: 'responseComplete'
        }, '*');

      } catch (error) {
        console.error('处理提问失败:', error);
        dialogWindow.postMessage({
          action: 'responseError',
          error: error.message
        }, '*');
      }
    }

    // 绑定完成状态的按钮事件
    function bindCompletedButtonEvents(buttonContainer, responseContent, selectedText, questionInput, responseContainer) {
      console.log('开始绑定完成状态按钮事件');

      const newCancelBtn = buttonContainer.querySelector('.llm-cancel-btn');
      const copyAnswerBtn = buttonContainer.querySelector('.llm-copy-answer-btn');
      const askAgainBtn = buttonContainer.querySelector('.llm-ask-again-btn');

      if (newCancelBtn) {
        newCancelBtn.addEventListener('click', removeExistingDialog);
        newCancelBtn.addEventListener('mouseenter', () => {
          newCancelBtn.style.background = '#e5e7eb';
        });
        newCancelBtn.addEventListener('mouseleave', () => {
          newCancelBtn.style.background = '#f3f4f6';
        });
      }

      if (copyAnswerBtn) {
        copyAnswerBtn.addEventListener('click', async () => {
          try {
            const textContent = responseContent.textContent.replace('🤖 AI正在思考中...', '').trim();
            await navigator.clipboard.writeText(textContent);

            const originalText = copyAnswerBtn.textContent;
            copyAnswerBtn.textContent = '已复制!';
            copyAnswerBtn.style.background = '#20c997';
            setTimeout(() => {
              copyAnswerBtn.textContent = originalText;
              copyAnswerBtn.style.background = '#28a745';
            }, 2000);
          } catch (err) {
            console.error('复制失败:', err);
            showCopyToast('复制失败，请手动复制');
          }
        });

        copyAnswerBtn.addEventListener('mouseenter', () => {
          if (copyAnswerBtn.textContent === '复制结果') {
            copyAnswerBtn.style.background = '#218838';
          }
        });
        copyAnswerBtn.addEventListener('mouseleave', () => {
          if (copyAnswerBtn.textContent === '复制结果') {
            copyAnswerBtn.style.background = '#28a745';
          }
        });
      }

      if (askAgainBtn) {
        askAgainBtn.addEventListener('click', () => {
          questionInput.value = '';
          questionInput.focus();
          responseContainer.style.display = 'none';

          buttonContainer.innerHTML = `
            <button class="llm-cancel-btn" style="background: #f3f4f6; color: #374151; border: none; padding: 10px 20px; border-radius: 6px; cursor: pointer; font-size: 14px; font-weight: 500; transition: all 0.2s;">取消</button>
            <button id="llm-ask-btn" style="background: #0366d6; color: white; border: none; padding: 10px 20px; border-radius: 6px; cursor: pointer; font-size: 14px; font-weight: 500; transition: all 0.2s; min-width: 80px;">提问</button>
          `;

          const newCancelBtn = buttonContainer.querySelector('.llm-cancel-btn');
          const newAskBtn = buttonContainer.querySelector('#llm-ask-btn');

          if (newCancelBtn) {
            newCancelBtn.addEventListener('click', removeExistingDialog);
          }
          if (newAskBtn) {
            newAskBtn.addEventListener('click', () => handleAskQuestion(selectedText, questionInput, newAskBtn));
          }
        });

        askAgainBtn.addEventListener('mouseenter', () => {
          askAgainBtn.style.background = '#0256cc';
        });
        askAgainBtn.addEventListener('mouseleave', () => {
          askAgainBtn.style.background = '#0366d6';
        });
      }

      console.log('所有按钮事件绑定完成');
    }

    // 处理提问请求 - 完全重写的安全版本
    async function handleAskQuestion(selectedText, questionInput, askBtn) {
      const question = questionInput.value.trim();
      if (!question) {
        showCopyToast('请输入您的问题');
        questionInput.focus();
        return;
      }

      // 禁用按钮并显示加载状态
      askBtn.disabled = true;
      askBtn.textContent = '提问中...';
      askBtn.style.background = '#9ca3af';

      const responseContainer = document.getElementById('llm-response-container');
      const responseContent = document.getElementById('llm-response-content');
      const buttonContainer = askBtn.parentElement;

      responseContainer.style.display = 'block';
      responseContent.innerHTML = '🤖 AI正在思考中...';

      try {
        const prompt = `基于以下选中的文本内容回答问题：

      选中文本：
      ${selectedText}

      用户问题：
      ${question}

      请提供详细、准确的回答，使用Markdown格式，数学公式请使用LaTeX语法。如果涉及数学概念，请用适当的数学符号和公式来解释。`;

        console.log('开始API调用');

        await callLLMAPI(prompt, (chunk, accumulated) => {
          const parsedContent = parseMarkdown(accumulated);
          responseContent.innerHTML = parsedContent;

          // 延迟渲染数学公式，增加防抖时间
          clearTimeout(window.askMathRenderTimeout);
          window.askMathRenderTimeout = setTimeout(async () => {
            try {
              await renderMath(responseContent);
            } catch (err) {
              console.error('流式数学公式渲染失败:', err);
            }
          }, 600); // 增加到600ms

          responseContent.scrollTop = responseContent.scrollHeight;
        });

        console.log('API调用完成，开始最终渲染');

        // 最终渲染 - 使用非阻塞方式
        clearTimeout(window.askMathRenderTimeout);

        // 异步渲染，不阻塞后续代码
        renderMath(responseContent).then((success) => {
          if (success) {
            console.log('最终数学公式渲染完成');
          } else {
            console.log('数学公式渲染跳过');
          }
        }).catch(err => {
          console.error('最终数学公式渲染异常:', err);
        });

        // 立即更新按钮布局，不等待数学公式渲染
        console.log('更新按钮布局');
        buttonContainer.innerHTML = `
          <button class="llm-cancel-btn" style="background: #f3f4f6; color: #374151; border: none; padding: 10px 20px; border-radius: 6px; cursor: pointer; font-size: 14px; font-weight: 500; transition: all 0.2s;">关闭</button>
          <button class="llm-copy-answer-btn" style="background: #28a745; color: white; border: none; padding: 10px 20px; border-radius: 6px; cursor: pointer; font-size: 14px; font-weight: 500; transition: all 0.2s;">复制结果</button>
          <button class="llm-ask-again-btn" style="background: #0366d6; color: white; border: none; padding: 10px 20px; border-radius: 6px; cursor: pointer; font-size: 14px; font-weight: 500; transition: all 0.2s;">继续提问</button>
        `;

        // 使用 requestAnimationFrame 确保 DOM 更新完成后再绑定事件
        requestAnimationFrame(() => {
          bindCompletedButtonEvents(buttonContainer, responseContent, selectedText, questionInput, responseContainer);
        });

        console.log('提问处理完成');

      } catch (error) {
        console.error('提问失败:', error);
        responseContent.innerHTML = `<div style="color: #dc3545; text-align: center; padding: 20px;">
          <div style="font-size: 24px; margin-bottom: 8px;">❌</div>
          <div>请求失败: ${escapeHtml(error.message)}</div>
        </div>`;

        // 错误情况下重置按钮布局
        buttonContainer.innerHTML = `
          <button class="llm-cancel-btn" style="background: #f3f4f6; color: #374151; border: none; padding: 10px 20px; border-radius: 6px; cursor: pointer; font-size: 14px; font-weight: 500; transition: all 0.2s;">取消</button>
          <button id="llm-ask-btn" style="background: #0366d6; color: white; border: none; padding: 10px 20px; border-radius: 6px; cursor: pointer; font-size: 14px; font-weight: 500; transition: all 0.2s; min-width: 80px;">提问</button>
        `;

        const newCancelBtn = buttonContainer.querySelector('.llm-cancel-btn');
        const newAskBtn = buttonContainer.querySelector('#llm-ask-btn');

        if (newCancelBtn) {
          newCancelBtn.addEventListener('click', removeExistingDialog);
        }
        if (newAskBtn) {
          newAskBtn.addEventListener('click', () => handleAskQuestion(selectedText, questionInput, newAskBtn));
        }
      }
    }

    // 处理文本的主函数
    async function handleTextProcessing(type, text) {
      console.log('开始处理文本:', type, text);

      if (type === 'ask') {
        showAskDialog(text);
        return;
      }

      try {
        let prompt = '';
        switch (type) {
          case 'explain':
            prompt = `请详细解释以下文本的含义、背景和重要概念。如果涉及数学内容，请使用适当的数学符号和公式：\n\n${text}`;
            break;
          case 'translate':
            prompt = `请将以下文本翻译成中文，如果已经是中文则翻译成英文。保持数学公式的原始格式：\n\n${text}`;
            break;
          case 'summarize':
            prompt = `请总结以下文本的主要内容和关键点。如果包含数学内容，请保留重要的数学表达式：\n\n${text}`;
            break;
          default:
            prompt = `请处理以下文本：\n\n${text}`;
        }

        showStreamingDialog(type, text);

        await callLLMAPI(prompt, (chunk, accumulated) => {
          updateStreamingDialog(accumulated);
        });

        showStreamingComplete();

      } catch (error) {
        console.error('处理文本时出错:', error);
        showErrorDialog(error.message);
      }
    }

    // 调用LLM API
    async function callLLMAPI(prompt, onChunk = null) {
      const config = await new Promise((resolve) => {
        chrome.storage.local.get(['apiKey', 'apiUrl', 'modelName' ], (result) => {
          resolve({
            apiKey: result.apiKey || 'sk-c7ce2e08725e4bf492395503feba6d92',
            apiUrl: result.apiUrl || 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
            modelName: result.modelName || 'qwen-max'
          });
        });
      });

      const requestBody = {
        model: config.modelName,
        messages: [
          {
            role: "system",
            content: "你是一个专业的翻译和解释助手。请使用Markdown格式回答，数学公式请使用LaTeX语法。对于数学内容，请尽可能使用标准的数学符号和公式来表达，让内容更加直观和专业。"
          },
          { role: "user", content: prompt }
        ],
        temperature: 0.7,
        max_tokens: 2000, // 增加token限制
        stream: true
      };

      const response = await fetch(config.apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${config.apiKey}`
        },
        body: JSON.stringify(requestBody)
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`API请求失败: ${response.status} ${response.statusText} - ${errorText}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let result = '';

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          const chunk = decoder.decode(value, { stream: true });
          const lines = chunk.split('\n');

          for (const line of lines) {
            if (line.startsWith('data: ')) {
              const data = line.slice(6);
              if (data === '[DONE]') return result;

              try {
                const parsed = JSON.parse(data);
                if (parsed.choices?.[0]?.delta?.content) {
                  const content = parsed.choices[0].delta.content;
                  result += content;
                  if (onChunk) onChunk(content, result);
                }
              } catch (e) {
                // 忽略解析错误
              }
            }
          }
        }
      } finally {
        reader.releaseLock();
      }

      return result;
    }

    // 显示错误对话框
    function showErrorDialog(errorMessage) {
      removeExistingDialog();
      addStyles();

      const content = `
        <div style="text-align: center;">
          <div style="font-size: 48px; margin-bottom: 16px;">❌</div>
          <div style="font-size: 18px; font-weight: 600; margin-bottom: 12px; color: #dc3545 !important;">处理失败</div>
          <div style="font-size: 14px; color: #666 !important; line-height: 1.5;">${escapeHtml(errorMessage)}</div>
        </div>
      `;

      const { overlay, dialog } = createDialog('错误', content);

      const closeButton = dialog.querySelector('.llm-close-btn');
      closeButton.addEventListener('click', removeExistingDialog);

      document.documentElement.appendChild(overlay);
    }

    // 移除现有对话框 - 优化版
    function removeExistingDialog() {
      const existingOverlay = document.querySelector('.llm-overlay');
      if (existingOverlay) {
        existingOverlay.remove();
      }

      // 清理所有定时器
      clearTimeout(window.mathRenderTimeout);
      clearTimeout(window.askMathRenderTimeout);

      // 清理渲染队列
      mathRenderQueue.clear();
    }

    // HTML转义函数
    function escapeHtml(text) {
      const div = document.createElement('div');
      div.textContent = text;
      return div.innerHTML;
      }

    // ESC键关闭对话框
    document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      removeExistingDialog();
    }
    });

    // 初始化
    console.log('PDF Content script loaded successfully - Enhanced Math Support v2.0');

})();