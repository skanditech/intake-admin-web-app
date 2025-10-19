(function () {
  console.log("[Overlay] Script starting...");

  if (window.__INSPECTOR_READY__) {
    console.log("[Overlay] Already initialized, skipping");
    return; // prevent double mount
  }
  window.__INSPECTOR_READY__ = true;

  let enabled = false;
  let highlightEl = null;
  let selectorModal = null;
  let selectedElement = null;

  // Green box for hover highlight
  const box = document.createElement("div");
  Object.assign(box.style, {
    position: "fixed",
    pointerEvents: "none",
    zIndex: "2147483646",
    border: "2px solid #10b981",
    background: "rgba(16,185,129,0.08)",
  });

  // Blue box for modal element hover highlight
  const blueBox = document.createElement("div");
  Object.assign(blueBox.style, {
    position: "fixed",
    pointerEvents: "none",
    zIndex: "2147483647",
    border: "2px solid #3b82f6",
    background: "rgba(59,130,246,0.12)",
  });

  console.log("[Overlay] Highlight boxes created");

  function updateBox(el, boxElement = box) {
    const rect = el.getBoundingClientRect();
    boxElement.style.left = rect.left + "px";
    boxElement.style.top = rect.top + "px";
    boxElement.style.width = rect.width + "px";
    boxElement.style.height = rect.height + "px";
    if (!boxElement.parentNode) document.body.appendChild(boxElement);
  }

  function getElementLabel(el) {
    if (!(el instanceof Element)) return "unknown";
    let label = el.nodeName.toLowerCase();
    if (el.id) label += `#${el.id}`;
    if (el.className && typeof el.className === "string") {
      const classes = el.className.trim().split(/\s+/).slice(0, 2);
      if (classes.length) label += `.${classes.join(".")}`;
    }
    return label;
  }

  function createSelectorModal(clickedElement) {
    console.log("[Overlay] Creating selector modal");

    // Close existing modal if any
    closeSelectorModal();

    selectedElement = clickedElement;

    // Create modal container
    selectorModal = document.createElement("div");
    Object.assign(selectorModal.style, {
      position: "fixed",
      bottom: "20px",
      right: "20px",
      width: "350px",
      maxHeight: "500px",
      backgroundColor: "white",
      border: "1px solid #e5e7eb",
      borderRadius: "8px",
      boxShadow:
        "0 10px 15px -3px rgba(0,0,0,0.1), 0 4px 6px -2px rgba(0,0,0,0.05)",
      zIndex: "2147483647",
      fontFamily: "system-ui, -apple-system, sans-serif",
      fontSize: "13px",
      overflow: "hidden",
      display: "flex",
      flexDirection: "column",
    });

    // Header
    const header = document.createElement("div");
    Object.assign(header.style, {
      padding: "12px 16px",
      borderBottom: "1px solid #e5e7eb",
      fontWeight: "600",
      fontSize: "14px",
      backgroundColor: "#f9fafb",
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
    });
    header.textContent = "Select Element";

    // Close button
    const closeBtn = document.createElement("button");
    closeBtn.textContent = "×";
    Object.assign(closeBtn.style, {
      border: "none",
      background: "none",
      fontSize: "24px",
      cursor: "pointer",
      padding: "0",
      width: "24px",
      height: "24px",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      color: "#6b7280",
    });
    closeBtn.onclick = closeSelectorModal;
    header.appendChild(closeBtn);

    // Content container
    const content = document.createElement("div");
    Object.assign(content.style, {
      overflowY: "auto",
      maxHeight: "420px",
      padding: "8px",
    });

    // Build tree: parents -> clicked element -> children
    const elements = [];

    // Get parents (up to 5 levels)
    const parents = [];
    let parent = clickedElement.parentElement;
    let depth = 0;
    while (parent && parent !== document.body && depth < 5) {
      parents.unshift({ el: parent, level: depth, type: "parent" });
      parent = parent.parentElement;
      depth++;
    }
    elements.push(...parents);

    // Add clicked element
    elements.push({ el: clickedElement, level: depth, type: "selected" });

    // Add direct children
    const children = Array.from(clickedElement.children).slice(0, 10);
    children.forEach((child) => {
      elements.push({ el: child, level: depth + 1, type: "child" });
    });

    // Render elements
    elements.forEach(({ el, level, type }) => {
      const item = document.createElement("div");
      const indent =
        type === "parent" ? (5 - level) * 16 : type === "selected" ? 0 : 16;

      Object.assign(item.style, {
        padding: "8px 12px",
        paddingLeft: `${12 + indent}px`,
        margin: "2px 0",
        cursor: "pointer",
        borderRadius: "4px",
        backgroundColor: type === "selected" ? "#dbeafe" : "transparent",
        border:
          type === "selected" ? "1px solid #3b82f6" : "1px solid transparent",
        fontWeight: type === "selected" ? "600" : "normal",
        color: type === "parent" ? "#6b7280" : "#1f2937",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
      });

      const label = document.createElement("span");
      label.textContent = getElementLabel(el);
      item.appendChild(label);

      // Type badge
      if (type !== "selected") {
        const badge = document.createElement("span");
        badge.textContent = type === "parent" ? "↑" : "↓";
        Object.assign(badge.style, {
          fontSize: "10px",
          color: "#9ca3af",
          opacity: "0.7",
        });
        item.appendChild(badge);
      }

      // Hover effect
      item.onmouseenter = () => {
        item.style.backgroundColor =
          type === "selected" ? "#bfdbfe" : "#f3f4f6";
        updateBox(el, blueBox);
      };
      item.onmouseleave = () => {
        item.style.backgroundColor =
          type === "selected" ? "#dbeafe" : "transparent";
        blueBox.remove();
      };

      // Click to select
      item.onclick = (e) => {
        e.stopPropagation();
        selectElementForCapture(el);
      };

      content.appendChild(item);
    });

    selectorModal.appendChild(header);
    selectorModal.appendChild(content);
    document.body.appendChild(selectorModal);
  }

  function closeSelectorModal() {
    if (selectorModal) {
      selectorModal.remove();
      selectorModal = null;
    }
    blueBox.remove();
    selectedElement = null;
  }

  function selectElementForCapture(el) {
    console.log("[Overlay] Element selected for capture");
    closeSelectorModal();

    const selector = computeCssSelector(el);
    console.log("[Overlay] Computed selector:", selector);

    const label = prompt(
      'Label for this element (e.g., "listing title", "card", "price")?'
    );
    if (!label) {
      console.log("[Overlay] No label provided, canceling");
      return;
    }

    const note = prompt(
      'Optional note/instruction (e.g., "click to load more")'
    );

    let context = "field";
    if (label.toLowerCase().includes("card")) context = "card";
    else if (
      label.toLowerCase().includes("price") ||
      label.toLowerCase().includes("title")
    )
      context = "field";
    else if (
      label.toLowerCase().includes("next") ||
      label.toLowerCase().includes("page")
    )
      context = "pagination";

    // Capture full HTML including all children
    const html = el.outerHTML;

    // Also capture some metadata about the element
    const elementInfo = {
      tagName: el.tagName.toLowerCase(),
      id: el.id || null,
      className: el.className || null,
      childrenCount: el.children.length,
      textContent: el.textContent
        ? el.textContent.trim().substring(0, 200)
        : null, // First 200 chars
    };

    const payload = {
      label,
      note,
      context,
      selector: { css: selector },
      html: html,
      elementInfo: elementInfo,
    };

    console.log("[Overlay] Sending capture to parent:", {
      ...payload,
      html: html.substring(0, 100) + "...", // Log only first 100 chars
    });

    window.parent.postMessage(
      {
        type: "INSPECTOR_CAPTURE",
        payload: payload,
      },
      "*"
    );
  }

  function computeCssSelector(el) {
    if (!(el instanceof Element)) return "";
    const parts = [];
    while (el && el.nodeType === 1 && parts.length < 5) {
      let selector = el.nodeName.toLowerCase();
      if (el.id) {
        selector += `#${CSS.escape(el.id)}`;
        parts.push(selector);
        break;
      }
      const className = (el.className || "")
        .toString()
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      if (className.length)
        selector += "." + className.map((c) => CSS.escape(c)).join(".");
      const parent = el.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter(
          (n) => n.nodeName === el.nodeName
        );
        if (siblings.length > 1)
          selector += `:nth-of-type(${siblings.indexOf(el) + 1})`;
      }
      parts.unshift(selector);
      el = el.parentElement;
    }
    return parts.join(" > ");
  }

  function onMove(e) {
    if (!enabled) return;
    // Don't highlight if modal is open or if hovering over modal
    if (selectorModal) return;
    const el = e.target;
    highlightEl = el;
    updateBox(el);
  }

  function onClick(e) {
    if (!enabled) {
      console.log("[Overlay] Click ignored, not enabled");
      return;
    }

    // Ignore clicks on the selector modal itself
    if (selectorModal && selectorModal.contains(e.target)) {
      return;
    }

    console.log("[Overlay] Element clicked");
    e.preventDefault();
    e.stopPropagation();

    const el = e.target;

    // Hide green box and show selector modal
    box.remove();
    createSelectorModal(el);
  }

  function onKeyDown(e) {
    if (e.key === "Escape") {
      console.log("[Overlay] ESC pressed");
      // If modal is open, close it first
      if (selectorModal) {
        closeSelectorModal();
      } else {
        // Otherwise, disable inspect mode
        disable();
      }
    }
  }

  function enable() {
    if (enabled) {
      console.log("[Overlay] Already enabled");
      return;
    }
    console.log("[Overlay] Enabling inspect mode");
    enabled = true;
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKeyDown, true);
  }

  function disable() {
    console.log("[Overlay] Disabling inspect mode");
    enabled = false;
    box.remove();
    blueBox.remove();
    closeSelectorModal();
    document.removeEventListener("mousemove", onMove, true);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("keydown", onKeyDown, true);
  }

  // Listen for toggle from parent
  window.addEventListener("message", (ev) => {
    if (!ev.data || typeof ev.data !== "object") return;
    if (ev.data.type === "INSPECTOR_TOGGLE") {
      console.log("[Overlay] Received INSPECTOR_TOGGLE:", ev.data.enabled);
      ev.data.enabled ? enable() : disable();
    }
  });

  // Self-register so parent can verify presence (optional)
  console.log("[Overlay] Sending INSPECTOR_READY to parent");
  window.parent.postMessage({ type: "INSPECTOR_READY" }, "*");
  console.log("[Overlay] Initialization complete");
})();
