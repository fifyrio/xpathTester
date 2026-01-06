// State management
let currentMode = "relative"
let results = []

// DOM elements
const xpathInput = document.getElementById("xpathInput")
const evaluateBtn = document.getElementById("evaluateBtn")
const clearBtn = document.getElementById("clearBtn")
const resultsContainer = document.getElementById("results")
const resultCount = document.getElementById("resultCount")
const statusText = document.getElementById("statusText")
const toggleButtons = document.querySelectorAll(".toggle-btn")
const closeBtn = document.getElementById("closeBtn")
const pinBtn = document.getElementById("pinBtn")

// Initialize
document.addEventListener("DOMContentLoaded", () => {
  loadSavedXPath()
  setupEventListeners()
})

// Setup event listeners
function setupEventListeners() {
  evaluateBtn.addEventListener("click", evaluateXPath)
  clearBtn.addEventListener("click", clearInput)
  closeBtn.addEventListener("click", () => window.close())

  pinBtn.addEventListener("click", async () => {
    const [tab] = await window.chrome.tabs.query({ active: true, currentWindow: true })

    // 打开侧边栏
    await window.chrome.sidePanel.open({ tabId: tab.id })

    // 保存固定状态
    await window.chrome.storage.local.set({ isPinned: true })

    // 关闭 popup
    window.close()
  })

  toggleButtons.forEach((btn) => {
    btn.addEventListener("click", (e) => {
      toggleButtons.forEach((b) => b.classList.remove("active"))
      e.target.classList.add("active")
      currentMode = e.target.dataset.mode
    })
  })

  xpathInput.addEventListener("input", () => {
    window.chrome.storage.local.set({ savedXPath: xpathInput.value })
  })

  // Keyboard shortcuts
  xpathInput.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      evaluateXPath()
    }
  })
}

// Load saved XPath from storage
function loadSavedXPath() {
  window.chrome.storage.local.get(["savedXPath"], (result) => {
    if (result.savedXPath) {
      xpathInput.value = result.savedXPath
    }
  })
}

// Clear input
function clearInput() {
  xpathInput.value = ""
  results = []
  renderResults()
  window.chrome.storage.local.remove("savedXPath")
  updateStatus("已清空", "ready")

  // 清除页面上的高亮
  clearHighlights()
}

// Evaluate XPath
async function evaluateXPath() {
  const xpath = xpathInput.value.trim()

  if (!xpath) {
    showError("请输入 XPath 表达式")
    return
  }

  updateStatus("执行中...", "processing")

  try {
    const [tab] = await window.chrome.tabs.query({ active: true, currentWindow: true })

    await window.chrome.scripting
      .executeScript({
        target: { tabId: tab.id },
        files: ["content.js"],
      })
      .catch(() => {
        // Content script may already be injected
      })

    const response = await window.chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: evaluateXPathInPage,
      args: [xpath, currentMode],
    })

    if (response && response[0] && response[0].result) {
      const data = response[0].result

      if (data.error) {
        showError(data.error)
        updateStatus("错误", "error")
      } else {
        results = data.results
        renderResults()
        updateStatus(`找到 ${results.length} 个结果`, "success")
        if (results.length > 0) {
          await highlightElementsOnPage(xpath)
        }
      }
    }
  } catch (error) {
    showError("执行失败: " + error.message)
    updateStatus("错误", "error")
  }
}

// Function to inject into page
function evaluateXPathInPage(xpath, mode) {
  function getRelativeXPath(element) {
    if (element.id) {
      return `//*[@id="${element.id}"]`
    }

    const paths = []
    for (; element && element.nodeType === Node.ELEMENT_NODE; element = element.parentNode) {
      let index = 0
      let sibling = element.previousSibling

      while (sibling) {
        if (sibling.nodeType === Node.ELEMENT_NODE && sibling.nodeName === element.nodeName) {
          index++
        }
        sibling = sibling.previousSibling
      }

      const tagName = element.nodeName.toLowerCase()
      const pathIndex = index ? `[${index + 1}]` : ""
      paths.unshift(`${tagName}${pathIndex}`)
    }

    return paths.length ? `//${paths.join("/")}` : ""
  }

  function getAbsoluteXPath(element) {
    const paths = []

    for (; element && element.nodeType === Node.ELEMENT_NODE; element = element.parentNode) {
      let index = 1
      let sibling = element.previousSibling

      while (sibling) {
        if (sibling.nodeType === Node.ELEMENT_NODE && sibling.nodeName === element.nodeName) {
          index++
        }
        sibling = sibling.previousSibling
      }

      const tagName = element.nodeName.toLowerCase()
      paths.unshift(`${tagName}[${index}]`)
    }

    return "/" + paths.join("/")
  }

  try {
    const results = []
    const xpathResult = document.evaluate(xpath, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null)

    for (let i = 0; i < xpathResult.snapshotLength; i++) {
      const node = xpathResult.snapshotItem(i)

      let content = ""
      if (node.nodeType === Node.TEXT_NODE) {
        content = node.textContent.trim()
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        content = node.textContent.trim() || node.outerHTML
      } else {
        content = node.toString()
      }

      let elementXPath = ""
      if (mode === "relative" || mode === "both") {
        elementXPath = getRelativeXPath(node)
      }
      if (mode === "absolute" || mode === "both") {
        const absXPath = getAbsoluteXPath(node)
        elementXPath = elementXPath ? `${elementXPath}\n${absXPath}` : absXPath
      }

      results.push({
        content: content.substring(0, 500), // Limit content length
        xpath: elementXPath,
        tagName: node.nodeName,
        index: i,
      })
    }

    return { results }
  } catch (error) {
    return { error: error.message }
  }
}

// Render results
function renderResults() {
  if (results.length === 0) {
    resultsContainer.innerHTML = `
      <div class="empty-state">
        <svg class="empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="11" cy="11" r="8"></circle>
          <path d="m21 21-4.35-4.35"></path>
        </svg>
        <p>没有找到匹配的元素</p>
      </div>
    `
    resultCount.textContent = "0 个结果"
    return
  }

  resultsContainer.innerHTML = results
    .map(
      (result, index) => `
    <div class="result-item" data-index="${index}">
      <div class="result-item-header">
        <span class="result-tag">&lt;${result.tagName.toLowerCase()}&gt;</span>
        <span class="result-index">#${index + 1}</span>
      </div>
      <div class="result-content">${escapeHtml(result.content)}</div>
      ${result.xpath ? `<div class="result-xpath">${escapeHtml(result.xpath)}</div>` : ""}
    </div>
  `,
    )
    .join("")

  resultCount.textContent = `${results.length} 个结果`

  // Add click handlers to highlight elements
  document.querySelectorAll(".result-item").forEach((item) => {
    item.addEventListener("click", () => {
      const index = Number.parseInt(item.dataset.index)
      highlightElement(index)
    })
  })
}

// Highlight element on page
async function highlightElement(index) {
  try {
    const [tab] = await window.chrome.tabs.query({ active: true, currentWindow: true })

    await window.chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (xpath, idx) => {
        try {
          const xpathResult = document.evaluate(xpath, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null)

          const element = xpathResult.snapshotItem(idx)
          if (element && element.nodeType === Node.ELEMENT_NODE) {
            element.scrollIntoView({ behavior: "smooth", block: "center" })

            // 临时强化高亮效果
            const originalOutline = element.style.outline
            const originalBoxShadow = element.style.boxShadow

            element.style.outline = "3px solid #10b981"
            element.style.outlineOffset = "2px"
            element.style.boxShadow = "0 0 20px rgba(16, 185, 129, 0.8)"

            setTimeout(() => {
              element.style.outline = "2px solid #06b6d4"
              element.style.boxShadow = "0 0 10px rgba(6, 182, 212, 0.5)"
            }, 1000)
          }
        } catch (error) {
          console.error("[v0] Failed to highlight specific element:", error)
        }
      },
      args: [xpathInput.value, index],
    })
  } catch (error) {
    console.error("[v0] Failed to highlight element:", error)
  }
}

async function highlightElementsOnPage(xpath) {
  try {
    const [tab] = await window.chrome.tabs.query({ active: true, currentWindow: true })

    await window.chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (xpathExpression) => {
        // 清除之前的高亮
        document.querySelectorAll(".xpath-highlight").forEach((el) => {
          el.classList.remove("xpath-highlight")
          el.style.outline = ""
          el.style.outlineOffset = ""
          el.style.boxShadow = ""
        })

        try {
          const xpathResult = document.evaluate(
            xpathExpression,
            document,
            null,
            XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
            null,
          )

          // 高亮所有匹配的元素
          for (let i = 0; i < xpathResult.snapshotLength; i++) {
            const element = xpathResult.snapshotItem(i)
            if (element && element.nodeType === Node.ELEMENT_NODE) {
              element.classList.add("xpath-highlight")
              element.style.outline = "2px solid #06b6d4"
              element.style.outlineOffset = "2px"
              element.style.boxShadow = "0 0 10px rgba(6, 182, 212, 0.5)"
            }
          }

          // 滚动到第一个元素
          if (xpathResult.snapshotLength > 0) {
            const firstElement = xpathResult.snapshotItem(0)
            if (firstElement && firstElement.scrollIntoView) {
              firstElement.scrollIntoView({ behavior: "smooth", block: "center" })
            }
          }

          return xpathResult.snapshotLength
        } catch (error) {
          console.error("[v0] XPath evaluation error:", error)
          return 0
        }
      },
      args: [xpath],
    })
  } catch (error) {
    console.error("[v0] Failed to highlight elements:", error)
  }
}

async function clearHighlights() {
  try {
    const [tab] = await window.chrome.tabs.query({ active: true, currentWindow: true })

    await window.chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        document.querySelectorAll(".xpath-highlight").forEach((el) => {
          el.classList.remove("xpath-highlight")
          el.style.outline = ""
          el.style.outlineOffset = ""
          el.style.boxShadow = ""
        })
      },
    })
  } catch (error) {
    console.error("[v0] Failed to clear highlights:", error)
  }
}

// Show error message
function showError(message) {
  resultsContainer.innerHTML = `
    <div class="error-message">
      <strong>错误:</strong> ${escapeHtml(message)}
    </div>
  `
  resultCount.textContent = "错误"
}

// Update status
function updateStatus(text, state) {
  statusText.textContent = text
  const statusDot = document.querySelector(".status-dot")

  if (state === "processing") {
    statusDot.style.background = "#3b82f6"
  } else if (state === "error") {
    statusDot.style.background = "#ef4444"
  } else if (state === "success") {
    statusDot.style.background = "#10b981"
  } else {
    statusDot.style.background = "#10b981"
  }
}

// Escape HTML
function escapeHtml(text) {
  const div = document.createElement("div")
  div.textContent = text
  return div.innerHTML
}
