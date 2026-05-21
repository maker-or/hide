import './index.css';

// Declare types for window.electronAPI
declare global {
  interface Window {
    electronAPI: {
      sendMessage: (threadId: string, content: string) => Promise<{ success: boolean; error?: string }>;
      getThreads: () => Promise<any[]>;
      loadThread: (id: string) => Promise<any>;
      saveThread: (thread: any) => Promise<{ success: boolean }>;
      deleteThread: (id: string) => Promise<{ success: boolean }>;
      hideWindow: () => Promise<void>;
      onChunk: (callback: (chunk: string) => void) => () => void;
      onThinkingChunk: (callback: (chunk: string) => void) => () => void;
      onDone: (callback: (data: { thread: any; fullText: string }) => void) => () => void;
      onError: (callback: (error: string) => void) => () => void;
      onThreadUpdated: (callback: (thread: any) => void) => () => void;
    };
  }
}

// Global UI State
let currentThreadId: string = `thread_${Date.now()}`;
let isStreaming = false;
let activeText = "";
let activeThinkingText = "";

// Element references
let promptInput: HTMLInputElement;
let chatArea: HTMLElement;
let emptyState: HTMLElement;
let messageList: HTMLElement;
let historyDrawer: HTMLElement;
let historyList: HTMLElement;
let loader: HTMLElement;
let threadTitle: HTMLElement;

// Active streaming message elements
let activeAssistantMessageBody: HTMLElement | null = null;
let activeThinkingBlock: HTMLElement | null = null;

// Helper to escape HTML and prevent XSS
function escapeHTML(text: string): string {
  if (!text) return "";
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// Markdown rendering via `marked`
import { marked } from "marked";

marked.setOptions({
  breaks: true,
  gfm: true,
});

function formatMarkdown(text: string): string {
  if (!text) return "";
  try {
    return marked.parse(text, { async: false }) as string;
  } catch {
    return escapeHTML(text);
  }
}

// Format Unix timestamp to human readable date
const formatDate = (timestamp: number) => {
  const date = new Date(timestamp);
  return date.toLocaleDateString(undefined, { 
    month: 'short', 
    day: 'numeric', 
    hour: '2-digit', 
    minute: '2-digit' 
  });
};

// Scroll chat area to bottom
const scrollToBottom = () => {
  if (chatArea) {
    chatArea.scrollTop = chatArea.scrollHeight;
  }
};

// Start a fresh, empty conversation
function startNewThread() {
  currentThreadId = `thread_${Date.now()}`;
  promptInput.value = "";
  messageList.innerHTML = "";
  
  emptyState.classList.remove('hidden');
  messageList.classList.add('hidden');
  historyDrawer.classList.add('hidden');
  
  threadTitle.innerText = "New Conversation";
  promptInput.focus();
}

// Load a past thread from storage
async function loadThread(id: string) {
  try {
    const thread = await window.electronAPI.loadThread(id);
    if (!thread) return;

    currentThreadId = id;
    promptInput.value = "";
    messageList.innerHTML = "";
    
    emptyState.classList.add('hidden');
    messageList.classList.remove('hidden');
    historyDrawer.classList.add('hidden');
    
    threadTitle.innerText = thread.title;

    // Render loaded messages
    thread.messages.forEach((msg: any) => {
      const msgItem = document.createElement('div');
      msgItem.className = `message-item ${msg.role}`;
      
      const header = document.createElement('div');
      header.className = 'message-header';
      header.innerText = msg.role === 'user' ? 'You' : 'AI Companion';
      msgItem.appendChild(header);

      const body = document.createElement('div');
      body.className = 'message-body';
      body.innerHTML = msg.role === 'user' ? escapeHTML(msg.content) : formatMarkdown(msg.content);
      msgItem.appendChild(body);

      messageList.appendChild(msgItem);
    });

    scrollToBottom();
    promptInput.focus();
  } catch (err) {
    console.error("Error loading thread:", err);
  }
}

// Fetch and render the history drawer
async function refreshThreadsList() {
  try {
    const threads = await window.electronAPI.getThreads();
    if (threads.length === 0) {
      historyList.innerHTML = `<div style="padding: 24px; text-align: center; color: rgba(255,255,255,0.3); font-size: 13px;">No past conversations found.</div>`;
      return;
    }

    historyList.innerHTML = threads.map((t: any) => `
      <div class="history-item ${t.id === currentThreadId ? 'active' : ''}" data-id="${t.id}">
        <div class="history-item-icon">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
          </svg>
        </div>
        <div class="history-item-details">
          <div class="history-item-title">${escapeHTML(t.title)}</div>
          <div class="history-item-meta">${formatDate(t.updatedAt)} • ${t.messages.length} messages</div>
        </div>
        <button class="history-delete-btn" data-delete-id="${t.id}" title="Delete chat">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
          </svg>
        </button>
      </div>
    `).join('');

    // Bind item click
    historyList.querySelectorAll('.history-item').forEach(item => {
      item.addEventListener('click', () => {
        const id = item.getAttribute('data-id');
        if (id) loadThread(id);
      });
    });

    // Bind delete click
    historyList.querySelectorAll('.history-delete-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-delete-id');
        if (id && confirm('Delete this conversation?')) {
          await window.electronAPI.deleteThread(id);
          refreshThreadsList();
          if (id === currentThreadId) {
            startNewThread();
          }
        }
      });
    });
  } catch (err) {
    console.error("Error refreshing threads list:", err);
  }
}

// Toggle drawer visibility
function toggleHistory() {
  if (historyDrawer.classList.contains('hidden')) {
    refreshThreadsList();
    historyDrawer.classList.remove('hidden');
  } else {
    historyDrawer.classList.add('hidden');
    promptInput.focus();
  }
}

// Trigger sending input prompt to AI
async function sendMessage() {
  const content = promptInput.value.trim();
  if (!content || isStreaming) return;

  isStreaming = true;
  loader.classList.remove('hidden');

  // Hide empty state if first message
  if (!emptyState.classList.contains('hidden')) {
    emptyState.classList.add('hidden');
    messageList.classList.remove('hidden');
  }

  // Render User Message
  const userMsgElement = document.createElement('div');
  userMsgElement.className = 'message-item user';
  userMsgElement.innerHTML = `
    <div class="message-header">You</div>
    <div class="message-body">${escapeHTML(content)}</div>
  `;
  messageList.appendChild(userMsgElement);
  scrollToBottom();

  // Create empty assistant element
  const assistantMsgElement = document.createElement('div');
  assistantMsgElement.className = 'message-item assistant';
  
  const header = document.createElement('div');
  header.className = 'message-header';
  header.innerText = 'AI Companion';
  assistantMsgElement.appendChild(header);

  // Hidden thinking block for deep-think models
  const thinkingBlock = document.createElement('div');
  thinkingBlock.className = 'thinking-block hidden';
  assistantMsgElement.appendChild(thinkingBlock);

  // Streaming text body
  const body = document.createElement('div');
  body.className = 'message-body';
  body.innerHTML = `<span class="typing-cursor"></span>`;
  assistantMsgElement.appendChild(body);

  messageList.appendChild(assistantMsgElement);
  scrollToBottom();

  // Reset streaming state
  activeAssistantMessageBody = body;
  activeThinkingBlock = thinkingBlock;
  activeText = "";
  activeThinkingText = "";

  promptInput.value = "";

  // Call main process API
  await window.electronAPI.sendMessage(currentThreadId, content);
}

// On DOM Loaded, wire up controls and bindings
window.addEventListener('DOMContentLoaded', () => {
  promptInput = document.getElementById('prompt-input') as HTMLInputElement;
  chatArea = document.getElementById('chat-area')!;
  emptyState = document.getElementById('empty-state')!;
  messageList = document.getElementById('message-list')!;
  historyDrawer = document.getElementById('history-drawer')!;
  historyList = document.getElementById('history-list')!;
  loader = document.getElementById('loader')!;
  threadTitle = document.getElementById('thread-title')!;

  // Handle enter key to send
  promptInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      sendMessage();
    }
  });

  // Handle keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    // Esc: Close drawer or hide window
    if (e.key === 'Escape') {
      if (!historyDrawer.classList.contains('hidden')) {
        historyDrawer.classList.add('hidden');
        promptInput.focus();
      } else {
        window.electronAPI.hideWindow();
      }
    }

    // Ctrl+N / Cmd+N: New thread
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      startNewThread();
    }

    // Ctrl+H / Cmd+H: Toggle history
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') {
      e.preventDefault();
      toggleHistory();
    }
  });

  // Focus input automatically
  promptInput.focus();

  // Hook up streaming events from main process
  window.electronAPI.onChunk((chunk) => {
    activeText += chunk;
    if (activeAssistantMessageBody) {
      const formatted = formatMarkdown(activeText);
      activeAssistantMessageBody.innerHTML = `${formatted}<span class="typing-cursor"></span>`;
      scrollToBottom();
    }
  });

  window.electronAPI.onThinkingChunk((chunk) => {
    activeThinkingText += chunk;
    if (activeThinkingBlock) {
      activeThinkingBlock.classList.remove('hidden');
      activeThinkingBlock.innerText = `Thinking:\n${activeThinkingText}`;
      scrollToBottom();
    }
  });

  window.electronAPI.onDone((data) => {
    isStreaming = false;
    loader.classList.add('hidden');
    
    if (activeAssistantMessageBody) {
      const formatted = formatMarkdown(data.fullText);
      activeAssistantMessageBody.innerHTML = formatted;
    }
    
    currentThreadId = data.thread.id;
    threadTitle.innerText = data.thread.title;
    
    activeAssistantMessageBody = null;
    activeThinkingBlock = null;
    promptInput.focus();
  });

  window.electronAPI.onError((errorMsg) => {
    isStreaming = false;
    loader.classList.add('hidden');
    
    if (activeAssistantMessageBody) {
      activeAssistantMessageBody.innerHTML = `<span style="color: #ef4444; font-weight: 500;">⚠️ Error: ${escapeHTML(errorMsg)}</span>`;
    }
    
    activeAssistantMessageBody = null;
    activeThinkingBlock = null;
    promptInput.focus();
  });

  window.electronAPI.onThreadUpdated((thread) => {
    currentThreadId = thread.id;
    threadTitle.innerText = thread.title;
  });
});

