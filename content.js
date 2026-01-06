// Content script for element picker
let isPickerActive = false
let hoveredElement = null
let overlay = null

// Declare chrome variable
const chrome = window.chrome

// Listen for keyboard shortcuts
document.addEventListener("keydown", (e) => {
  if (e.shiftKey && e.key === "C") {
    e.preventDefault()
    togglePicker()
  }
})

// Toggle element picker
function togglePicker() {
  isPickerActive = !isPickerActive

  if (isPickerActive) {
    startPicker()
  } else {
    stopPicker()
  }
}

// Start element picker
function startPicker() {
  // Create overlay
  overlay = document.createElement("div")
  overlay.id = "xpath-picker-overlay"
  overlay.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    z-index: 999999;
    pointer-events: none;
  `
  document.body.appendChild(overlay)

  // Add event listeners
  document.addEventListener("mouseover", handleMouseOver, true)
  document.addEventListener("click", handleClick, true)

  // Show notification
  showNotification("元素选择器已激活 - 点击元素获取 XPath")
}

// Stop element picker
function stopPicker() {
  if (overlay) {
    overlay.remove()
    overlay = null
  }

  if (hoveredElement) {
    hoveredElement.style.outline = ""
    hoveredElement = null
  }

  document.removeEventListener("mouseover", handleMouseOver, true)
  document.removeEventListener("click", handleClick, true)

  showNotification("元素选择器已停用")
}

// Handle mouse over
function handleMouseOver(e) {
  if (!isPickerActive) return

  e.preventDefault()
  e.stopPropagation()

  if (hoveredElement) {
    hoveredElement.style.outline = ""
  }

  hoveredElement = e.target
  hoveredElement.style.outline = "2px solid #06b6d4"
  hoveredElement.style.outlineOffset = "2px"
}

// Handle click
function handleClick(e) {
  if (!isPickerActive) return

  e.preventDefault()
  e.stopPropagation()

  const element = e.target
  const xpath = getElementXPath(element)

  // Send XPath to popup
  chrome.storage.local.set({ savedXPath: xpath })

  showNotification(`XPath 已复制: ${xpath}`)

  stopPicker()
}

// Get element XPath
function getElementXPath(element) {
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

// Show notification
function showNotification(message) {
  const notification = document.createElement("div")
  notification.style.cssText = `
    position: fixed;
    top: 20px;
    right: 20px;
    background: #0a0e1a;
    color: #f0f9ff;
    padding: 12px 20px;
    border-radius: 8px;
    border: 1px solid #06b6d4;
    box-shadow: 0 0 20px rgba(6, 182, 212, 0.5);
    z-index: 9999999;
    font-family: 'SF Mono', 'Monaco', monospace;
    font-size: 13px;
    animation: slideIn 0.3s ease-out;
  `

  notification.textContent = message
  document.body.appendChild(notification)

  setTimeout(() => {
    notification.style.animation = "slideOut 0.3s ease-out"
    setTimeout(() => notification.remove(), 300)
  }, 3000)
}

// Add animations
const style = document.createElement("style")
style.textContent = `
  @keyframes slideIn {
    from {
      transform: translateX(400px);
      opacity: 0;
    }
    to {
      transform: translateX(0);
      opacity: 1;
    }
  }
  
  @keyframes slideOut {
    from {
      transform: translateX(0);
      opacity: 1;
    }
    to {
      transform: translateX(400px);
      opacity: 0;
    }
  }
`
document.head.appendChild(style)
