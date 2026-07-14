(function () {
  const BUTTON_CLASS = "cme-export-button";
  const MENU_CLASS = "cme-menu";
  const TOOLTIP_CLASS = "cme-tooltip";
  const WRAPPER_CLASS = "cme-wrapper";
  const FALLBACK_TOOLBAR_CLASS = "cme-fallback-toolbar";
  const ENHANCE_RETRY_DELAYS = [250, 900, 1800, 3200];
  let activeMenu = null;
  let activeMenuAnchor = null;
  let activeTooltip = null;
  let enhanceFrame = null;
  let enhanceRetryTimers = [];

  function init() {
    if (!document.body) {
      window.setTimeout(init, 50);
      return;
    }

    scheduleEnhance();

    const observer = new MutationObserver(() => scheduleEnhance());
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-label", "class", "data-testid", "hidden", "style"]
    });

    window.setInterval(enhanceAllAnswers, 2500);

    document.addEventListener("click", (event) => {
      if (!event.target.closest(`.${WRAPPER_CLASS}, .${MENU_CLASS}`)) closeMenu();
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeMenu();
    });

    window.addEventListener("scroll", closeFloatingLayers, true);
    window.addEventListener("resize", closeFloatingLayers);
  }

  function scheduleEnhance() {
    if (enhanceFrame === null) {
      enhanceFrame = window.requestAnimationFrame(() => {
        enhanceFrame = null;
        enhanceAllAnswers();
      });
    }

    enhanceRetryTimers.forEach((timer) => window.clearTimeout(timer));
    enhanceRetryTimers = ENHANCE_RETRY_DELAYS.map((delay) =>
      window.setTimeout(enhanceAllAnswers, delay)
    );
  }

  function enhanceAllAnswers() {
    getAssistantRecords().forEach(({ turn, answer }) => {
      if (!turn || !answer) return;

      const existingControl = turn.querySelector(`.${WRAPPER_CLASS}`);
      const placement = findExportPlacement(turn);

      if (!placement) {
        if (existingControl) existingControl.remove();
        removeEmptyFallbackToolbars(turn);
        return;
      }

      const control = existingControl || createExportControl(answer);
      control.cmeAnswer = answer;
      insertControl(control, placement);
      removeEmptyFallbackToolbars(turn);
    });
  }

  function getAssistantRecords() {
    const records = [];
    const seen = new Set();

    getAssistantAnswers().forEach((rawAnswer) => {
      const answer = findBestAnswerContent(rawAnswer) || rawAnswer;
      const turn = getTurnContainer(answer);
      if (!turn || seen.has(turn) || !looksLikeAnswerContent(answer)) return;
      seen.add(turn);
      records.push({ turn, answer });
    });

    if (records.length) return sortRecords(records);

    Array.from(document.querySelectorAll('[data-testid^="conversation-turn-"], article')).forEach((turn) => {
      if (seen.has(turn) || !findExportPlacement(turn)) return;

      const answer = findBestAnswerContent(turn);
      if (!answer || !looksLikeAnswerContent(answer)) return;

      seen.add(turn);
      records.push({ turn, answer });
    });

    return sortRecords(records);
  }

  function sortRecords(records) {
    return records.sort((a, b) => {
      if (a.turn === b.turn) return 0;
      return a.turn.compareDocumentPosition(b.turn) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
  }

  function findBestAnswerContent(root) {
    const selectors = [
      '[data-message-author-role="assistant"] .markdown',
      '[data-message-author-role="assistant"] .prose',
      '[data-message-author-role="assistant"]',
      ".markdown",
      ".prose"
    ].join(",");

    const candidates = Array.from(root.matches?.(selectors) ? [root] : [])
      .concat(Array.from(root.querySelectorAll(selectors)))
      .filter((node) => {
        return (
          isVisibleEnough(node) &&
          looksLikeAnswerContent(node) &&
          !node.closest('[data-message-author-role="user"]')
        );
      });

    return candidates
      .sort((a, b) => scoreAnswerContent(b) - scoreAnswerContent(a))[0];
  }

  function looksLikeAnswerContent(node) {
    const text = (node.innerText || node.textContent || "").replace(/\s+/g, " ").trim();
    return (
      text.length > 0 &&
      !isThinkingOnlyNode(node) &&
      !node.matches?.('[data-message-author-role="user"]') &&
      !node.querySelector?.('textarea, [contenteditable="true"]')
    );
  }

  function scoreAnswerContent(node) {
    const textLength = (node.innerText || node.textContent || "").trim().length;
    const hasMarkdownClass = node.classList?.contains("markdown") ? 2000 : 0;
    const hasProseClass = node.classList?.contains("prose") ? 1000 : 0;
    const isAssistantNode = node.matches?.('[data-message-author-role="assistant"]') ? 500 : 0;
    return textLength + hasMarkdownClass + hasProseClass + isAssistantNode;
  }

  function isThinkingOnlyNode(node) {
    const text = (node.innerText || "").replace(/\s+/g, " ").trim();
    return /^(已思考|思考中|Thought for|Thinking).{0,40}$/i.test(text);
  }

  function removeEmptyFallbackToolbars(turn) {
    turn.querySelectorAll(`.${FALLBACK_TOOLBAR_CLASS}`).forEach((toolbar) => {
      if (!toolbar.querySelector(`.${WRAPPER_CLASS}`)) toolbar.remove();
    });
  }

  function createExportControl(answer) {
    const wrapper = document.createElement("span");
    wrapper.className = WRAPPER_CLASS;
    wrapper.cmeAnswer = answer;

    const button = document.createElement("button");
    button.type = "button";
    button.className = BUTTON_CLASS;
    button.setAttribute("aria-label", "导出");
    button.appendChild(createExportIcon());
    button.addEventListener("mouseover", stopHoverEvent);
    button.addEventListener("mousemove", stopHoverEvent);
    button.addEventListener("pointerover", stopHoverEvent);
    button.addEventListener("pointermove", stopHoverEvent);
    button.addEventListener("mouseenter", () => showTooltip(button, "导出"));
    button.addEventListener("mouseleave", hideTooltip);
    button.addEventListener("focus", () => showTooltip(button, "导出"));
    button.addEventListener("blur", hideTooltip);
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      hideTooltip();
      toggleMenu(wrapper, wrapper.cmeAnswer || answer);
    });

    wrapper.appendChild(button);
    return wrapper;
  }

  function stopHoverEvent(event) {
    event.stopPropagation();
  }

  function toggleMenu(wrapper, answer) {
    if (activeMenu && activeMenuAnchor === wrapper) {
      closeMenu();
      return;
    }

    closeMenu();

    const menu = document.createElement("div");
    menu.className = MENU_CLASS;
    menu.setAttribute("role", "menu");
    menu.append(
      menuItem("复制当前回答 Markdown", () => copyAnswer(answer)),
      menuItem("下载当前回答 .md", () => downloadSingleAnswer(answer)),
      menuItem("下载全部回答 .md", () => downloadAllAnswers())
    );

    document.body.appendChild(menu);
    positionFloatingMenu(wrapper, menu);
    activeMenu = menu;
    activeMenuAnchor = wrapper;
  }

  function menuItem(label, action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.setAttribute("role", "menuitem");
    button.addEventListener("click", async (event) => {
      event.stopPropagation();
      closeMenu();
      await action();
    });
    return button;
  }

  function closeMenu() {
    if (!activeMenu) return;
    activeMenu.remove();
    activeMenu = null;
    activeMenuAnchor = null;
  }

  function closeFloatingLayers() {
    closeMenu();
    hideTooltip();
  }

  function showTooltip(anchor, label) {
    hideTooltip();

    const tooltip = document.createElement("div");
    tooltip.className = TOOLTIP_CLASS;
    tooltip.textContent = label;
    document.body.appendChild(tooltip);
    positionTooltip(anchor, tooltip);
    activeTooltip = tooltip;
  }

  function hideTooltip() {
    if (!activeTooltip) return;
    activeTooltip.remove();
    activeTooltip = null;
  }

  function positionTooltip(anchor, tooltip) {
    const anchorRect = anchor.getBoundingClientRect();
    const tooltipRect = tooltip.getBoundingClientRect();
    const top = anchorRect.bottom + 8;
    const left = anchorRect.left + anchorRect.width / 2 - tooltipRect.width / 2;

    tooltip.style.top = `${Math.max(8, top)}px`;
    tooltip.style.left = `${clamp(left, 8, window.innerWidth - tooltipRect.width - 8)}px`;
  }

  function positionFloatingMenu(wrapper, menu) {
    const anchorRect = wrapper.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const gap = 8;
    const belowTop = anchorRect.bottom + gap;
    const aboveTop = anchorRect.top - menuRect.height - gap;
    const hasRoomBelow = belowTop + menuRect.height <= window.innerHeight - gap;
    const top = hasRoomBelow ? belowTop : Math.max(gap, aboveTop);
    const left = clamp(anchorRect.left, gap, window.innerWidth - menuRect.width - gap);

    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), Math.max(min, max));
  }

  async function copyAnswer(answer) {
    const markdown = answerToMarkdown(answer);
    if (!markdown) {
      alert("没有找到可复制的回答内容。");
      return;
    }

    try {
      await navigator.clipboard.writeText(markdown);
      showToast("已复制为 Markdown");
    } catch (error) {
      fallbackCopy(markdown);
      showToast("已复制为 Markdown");
    }
  }

  function fallbackCopy(markdown) {
    const textarea = document.createElement("textarea");
    textarea.value = markdown;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
  }

  function downloadSingleAnswer(answer) {
    const markdown = answerToMarkdown(answer);
    if (!markdown) {
      alert("没有找到可下载的回答内容。");
      return;
    }

    downloadMarkdown(fileName("chatgpt-answer"), markdown + "\n");
  }

  function downloadAllAnswers() {
    const answers = getAssistantRecords().map((record) => record.answer);
    if (!answers.length) {
      alert("还没有找到可导出的 ChatGPT 回答。请等回答生成完再试一次。");
      return;
    }

    const markdown = answers
      .map((answer, index) => `## 回答 ${index + 1}\n\n${answerToMarkdown(answer)}`)
      .join("\n\n---\n\n");

    downloadMarkdown(fileName("chatgpt-all-answers"), markdown + "\n");
  }

  function answerToMarkdown(answer) {
    return htmlToMarkdown(answer).trim();
  }

  function getAssistantAnswers() {
    const directMatches = Array.from(
      document.querySelectorAll('[data-message-author-role="assistant"]')
    ).filter((node) => looksLikeAnswerContent(node));

    if (directMatches.length) return directMatches;

    return [];
  }

  function getTurnContainer(answer) {
    return (
      answer.closest('[data-testid^="conversation-turn-"]') ||
      answer.closest("article") ||
      answer.parentElement
    );
  }

  function findExportPlacement(turn) {
    const row = findBottomActionRow(turn);
    const buttons = row ? actionButtonsIn(row) : [];
    const retryButton = findLastButton(buttons, isRetryButton) || findBottomButton(turn, isRetryButton);

    if (retryButton) return placementAfterButton(retryButton, row);
    if (!row) return null;

    const afterButton =
      inferRetryButtonFromRow(buttons) ||
      findLastButton(buttons, isCopyOrShareButton) ||
      buttons[buttons.length - 1];
    return afterButton ? placementAfterButton(afterButton, row) : { parent: row, after: null };
  }

  function insertControl(control, placement) {
    const parent = placement.parent;
    const after = placement.after;

    if (!parent) return;

    if (after && after.parentElement === parent) {
      if (after.nextSibling !== control) parent.insertBefore(control, after.nextSibling);
      return;
    }

    parent.appendChild(control);
  }

  function placementAfterButton(button, knownRow) {
    const row = knownRow || tightActionGroupForButton(button) || actionRowForButton(button);
    if (!row) return { parent: button.parentElement, after: button };

    let item = button;
    while (item.parentElement && item.parentElement !== row) item = item.parentElement;

    return { parent: row, after: item };
  }

  function tightActionGroupForButton(button) {
    let node = button.parentElement;

    for (let depth = 0; node && depth < 4; depth += 1) {
      const buttons = actionButtonsIn(node);
      const rect = node.getBoundingClientRect();
      if (buttons.length >= 2 && buttons.length <= 8 && isMostlyHorizontalButtonRow(node) && rect.width <= 420) {
        return node;
      }
      node = node.parentElement;
    }

    return null;
  }

  function findBottomButton(turn, predicate) {
    return actionButtonsIn(turn)
      .filter(predicate)
      .sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top)[0];
  }

  function findBottomActionRow(turn) {
    const rows = new Map();

    actionButtonsIn(turn).forEach((button) => {
      const row = actionRowForButton(button);
      if (row) rows.set(row, (rows.get(row) || 0) + 1);
    });

    return Array.from(rows.entries())
      .filter(([row, count]) => count >= 2 && count <= 12 && isVisible(row))
      .sort((a, b) => {
        const aRect = a[0].getBoundingClientRect();
        const bRect = b[0].getBoundingClientRect();
        return bRect.top - aRect.top || b[1] - a[1];
      })
      .map(([row]) => row)[0];
  }

  function actionRowForButton(button) {
    let node = button.parentElement;

    for (let depth = 0; node && depth < 5; depth += 1) {
      const count = actionButtonsIn(node).length;
      if (count >= 2 && count <= 12 && isMostlyHorizontalButtonRow(node)) return node;
      node = node.parentElement;
    }

    return null;
  }

  function actionButtonsIn(root) {
    return Array.from(root.querySelectorAll("button")).filter((button) => {
      return (
        isVisible(button) &&
        !button.closest(`.${WRAPPER_CLASS}, .${FALLBACK_TOOLBAR_CLASS}`) &&
        !button.closest("pre, code, table")
      );
    });
  }

  function isMostlyHorizontalButtonRow(row) {
    const buttons = actionButtonsIn(row);
    if (buttons.length < 2) return false;

    const tops = buttons.map((button) => Math.round(button.getBoundingClientRect().top));
    return Math.max(...tops) - Math.min(...tops) <= 12;
  }

  function isRetryButton(button) {
    return /retry|regenerate|try again|重新生成|重新回答|重试|再试一次|再生成|换一版/i.test(
      buttonLabel(button)
    );
  }

  function isCopyOrShareButton(button) {
    return /copy|share|复制|拷贝|分享/i.test(buttonLabel(button));
  }

  function inferRetryButtonFromRow(buttons) {
    const namedRetryButton = buttons.find(isRetryButton);
    if (namedRetryButton) return namedRetryButton;

    if (buttons.length >= 4 && isCopyOrShareButton(buttons[0])) return buttons[2];
    return null;
  }

  function findLastButton(buttons, predicate) {
    return buttons.filter(predicate).slice(-1)[0];
  }

  function buttonLabel(button) {
    return [
      button.getAttribute("aria-label"),
      button.getAttribute("title"),
      button.getAttribute("data-testid"),
      button.innerText,
      button.textContent
    ]
      .filter(Boolean)
      .join(" ");
  }

  function isVisible(element) {
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
  }

  function isVisibleEnough(element) {
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    return rect.height > 0 && rect.width > 0 && style.visibility !== "hidden" && style.display !== "none";
  }

  function htmlToMarkdown(root) {
    const clone = root.cloneNode(true);
    clone
      .querySelectorAll(
        [
          `.${WRAPPER_CLASS}`,
          `.${FALLBACK_TOOLBAR_CLASS}`,
          '[data-message-author-role="user"]',
          "button",
          "svg",
          "style",
          "script",
          ".sr-only"
        ].join(",")
      )
      .forEach((node) => node.remove());

    return normalizeBlankLines(childrenToMarkdown(clone).trim());
  }

  function childrenToMarkdown(node) {
    return Array.from(node.childNodes).map(nodeToMarkdown).join("");
  }

  function nodeToMarkdown(node) {
    if (node.nodeType === Node.TEXT_NODE) return escapeMarkdownText(node.textContent || "");
    if (node.nodeType !== Node.ELEMENT_NODE) return "";

    const tag = node.tagName.toLowerCase();
    const text = () => childrenToMarkdown(node);
    const block = (value) => `\n\n${value.trim()}\n\n`;
    const latex = mathToLatex(node);

    if (latex) return mathMarkdown(node, latex);

    if (tag === "br") return "\n";
    if (tag === "p") return block(text());
    if (/^h[1-6]$/.test(tag)) return block(`${"#".repeat(Number(tag[1]))} ${text().trim()}`);
    if (tag === "strong" || tag === "b") return `**${text().trim()}**`;
    if (tag === "em" || tag === "i") return `*${text().trim()}*`;
    if (tag === "blockquote") {
      const quote = text()
        .trim()
        .split("\n")
        .map((line) => `> ${line}`)
        .join("\n");
      return block(quote);
    }
    if (tag === "pre") return block(codeBlockFromPre(node));
    if (tag === "code") return inlineCode(node.textContent || "");
    if (tag === "a") return linkToMarkdown(node);
    if (tag === "ul") return block(listToMarkdown(node, false, 0));
    if (tag === "ol") return block(listToMarkdown(node, true, 0));
    if (tag === "li") return text();
    if (tag === "table") return block(tableToMarkdown(node));
    if (tag === "hr") return "\n\n---\n\n";

    if (["article", "div", "main", "section", "span"].includes(tag)) return text();
    return text();
  }

  function listToMarkdown(list, ordered, depth) {
    const items = Array.from(list.children).filter((child) => child.tagName.toLowerCase() === "li");

    return items
      .map((item, index) => {
        const nestedLists = Array.from(item.children).filter((child) =>
          ["ul", "ol"].includes(child.tagName.toLowerCase())
        );
        const clone = item.cloneNode(true);
        clone.querySelectorAll(":scope > ul, :scope > ol").forEach((node) => node.remove());

        const marker = ordered ? `${index + 1}. ` : "- ";
        const indent = "  ".repeat(depth);
        const line = `${indent}${marker}${childrenToMarkdown(clone).trim()}`;
        const nested = nestedLists
          .map((nestedList) =>
            listToMarkdown(nestedList, nestedList.tagName.toLowerCase() === "ol", depth + 1)
          )
          .join("\n");

        return nested ? `${line}\n${nested}` : line;
      })
      .join("\n");
  }

  function codeBlockFromPre(pre) {
    const code = pre.querySelector("code");
    const codeText = (code || pre).textContent.replace(/\n+$/g, "");
    const languageClass = code
      ? Array.from(code.classList).find((className) => className.startsWith("language-"))
      : "";
    const language = languageClass ? languageClass.replace("language-", "") : "";
    return `\`\`\`${language}\n${codeText}\n\`\`\``;
  }

  function inlineCode(value) {
    const code = value.replace(/\s+/g, " ").trim();
    if (code.includes("`")) return "`` " + code + " ``";
    return "`" + code + "`";
  }

  function linkToMarkdown(link) {
    const label = childrenToMarkdown(link).trim() || link.href;
    const href = link.href || "";
    if (!href || href.startsWith("javascript:")) return label;
    return `[${label}](${href})`;
  }

  function tableToMarkdown(table) {
    const rows = Array.from(table.querySelectorAll("tr")).map((row) =>
      Array.from(row.children).map((cell) => childrenToMarkdown(cell).replace(/\s+/g, " ").trim())
    );

    if (!rows.length) return "";
    const columnCount = Math.max(...rows.map((row) => row.length));
    const normalizedRows = rows.map((row) => {
      while (row.length < columnCount) row.push("");
      return row;
    });

    const header = normalizedRows[0];
    const divider = Array(columnCount).fill("---");
    const body = normalizedRows.slice(1);
    return [header, divider, ...body].map((row) => `| ${row.join(" | ")} |`).join("\n");
  }

  function mathToLatex(element) {
    if (!isMathElement(element)) return "";

    const directLatex =
      element.getAttribute("data-latex") ||
      element.getAttribute("data-tex") ||
      element.getAttribute("data-math");
    if (directLatex) return cleanLatex(directLatex);

    const annotation = element.querySelector(
      'annotation[encoding="application/x-tex"], annotation[encoding="text/x-tex"]'
    );
    if (annotation && annotation.textContent) return cleanLatex(annotation.textContent);

    const ariaLabel = element.getAttribute("aria-label");
    if (ariaLabel && /\\|_|[{}^]/.test(ariaLabel)) return cleanLatex(ariaLabel);

    return "";
  }

  function isMathElement(element) {
    const tag = element.tagName.toLowerCase();
    const classList = element.classList;

    return (
      tag === "math" ||
      tag === "mjx-container" ||
      classList.contains("katex") ||
      classList.contains("katex-display") ||
      classList.contains("math") ||
      classList.contains("math-inline") ||
      classList.contains("math-display") ||
      element.hasAttribute("data-latex") ||
      element.hasAttribute("data-tex") ||
      element.hasAttribute("data-math")
    );
  }

  function mathMarkdown(element, latex) {
    if (isDisplayMath(element)) return `\n\n\\[${latex}\\]\n\n`;
    return `\\(${latex}\\)`;
  }

  function isDisplayMath(element) {
    const display = element.getAttribute("display");
    return (
      display === "block" ||
      display === "true" ||
      element.classList.contains("katex-display") ||
      element.classList.contains("math-display") ||
      Boolean(element.closest(".katex-display, .math-display"))
    );
  }

  function cleanLatex(value) {
    return value.replace(/\u00a0/g, " ").trim();
  }

  function escapeMarkdownText(value) {
    return value.replace(/\u00a0/g, " ");
  }

  function normalizeBlankLines(value) {
    return value
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .replace(/^\s+|\s+$/g, "");
  }

  function cleanFilePart(value) {
    return value
      .trim()
      .replace(/[\\/:*?"<>|]+/g, "-")
      .replace(/\s+/g, "-")
      .slice(0, 80);
  }

  function fileName(prefix) {
    const title = cleanFilePart(document.title.replace(/ - ChatGPT$/i, "")) || "chatgpt";
    return `${prefix}-${title}-${timeStamp()}.md`;
  }

  function timeStamp() {
    const now = new Date();
    const pad = (value) => String(value).padStart(2, "0");
    return (
      [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join("") +
      "-" +
      [pad(now.getHours()), pad(now.getMinutes()), pad(now.getSeconds())].join("")
    );
  }

  function downloadMarkdown(filename, markdown) {
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function showToast(message) {
    const existing = document.querySelector(".cme-toast");
    if (existing) existing.remove();

    const toast = document.createElement("div");
    toast.className = "cme-toast";
    toast.textContent = message;
    document.body.appendChild(toast);
    window.setTimeout(() => toast.remove(), 1600);
  }

  function createExportIcon() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");

    ["M12 3v10", "m8 9 4 4 4-4", "M5 15v4h14v-4"].forEach((shape) => {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", shape);
      svg.appendChild(path);
    });

    return svg;
  }

  init();
})();
