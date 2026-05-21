import { app, BrowserWindow, ipcMain, globalShortcut } from "electron";
import path from "node:path";
import fs from "node:fs";
import started from "electron-squirrel-startup";
import { create } from "@polarish/ai";

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let polarishClient: any = null;

// Helper to get local thread storage directory
const getThreadsDir = () => {
  const dir = path.join(app.getPath("userData"), "threads");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
};

// Types for local thread storage
interface ThreadMessage {
  role: "user" | "assistant";
  content: string;
  timestamp: number;
}

interface Thread {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ThreadMessage[];
}

// Thread Operations
function listThreads(): Thread[] {
  const dir = getThreadsDir();
  try {
    const files = fs.readdirSync(dir);
    const threads: Thread[] = [];
    for (const file of files) {
      if (file.endsWith(".json")) {
        try {
          const filePath = path.join(dir, file);
          const data = fs.readFileSync(filePath, "utf-8");
          const parsed = JSON.parse(data);
          threads.push(parsed);
        } catch (err) {
          console.error("Error reading thread file:", file, err);
        }
      }
    }
    return threads.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (err) {
    console.error("Error listing threads:", err);
    return [];
  }
}

function loadThread(id: string): Thread | null {
  const dir = getThreadsDir();
  const filePath = path.join(dir, `${id}.json`);
  if (!fs.existsSync(filePath)) return null;
  try {
    const data = fs.readFileSync(filePath, "utf-8");
    return JSON.parse(data);
  } catch (err) {
    console.error("Error loading thread:", id, err);
    return null;
  }
}

function saveThread(thread: Thread) {
  const dir = getThreadsDir();
  const filePath = path.join(dir, `${thread.id}.json`);
  fs.writeFileSync(filePath, JSON.stringify(thread, null, 2), "utf-8");
}

function deleteThread(id: string) {
  const dir = getThreadsDir();
  const filePath = path.join(dir, `${id}.json`);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

// Initialize Polarish client
const getPolarishClient = () => {
  if (!polarishClient) {
    // If running in development (Vite dev server URL exists), use it as origin
    // Otherwise fallback to file:// or standard app package protocol
    const origins = MAIN_WINDOW_VITE_DEV_SERVER_URL
      ? [MAIN_WINDOW_VITE_DEV_SERVER_URL, "http://localhost:5173"]
      : ["file://", "http://localhost:5173"];

    polarishClient = create({
      baseUrl: "http://127.0.0.1:4318",
      origin: origins,
    });
  }
  return polarishClient;
};

const createWindow = () => {
  // Create the browser window with transparent, frameless, and always-on-top configurations
  mainWindow = new BrowserWindow({
    width: 750,
    height: 500,
    frame: false,
    transparent: true,
    hasShadow: true,
    resizable: false,
    show: false, // Show window when it is ready or via shortcut
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Always on top configurations
  mainWindow.setAlwaysOnTop(true, "screen-saver");
  mainWindow.on("blur", () => {
    if (mainWindow) {
      mainWindow.setAlwaysOnTop(true, "screen-saver");
    }
  });

  // Content Protection enabled
  mainWindow.setContentProtection(true);

  // and load the index.html of the app.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }

  mainWindow.once("ready-to-show", () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
};

// IPC Handlers
ipcMain.handle("thread:list", () => {
  return listThreads();
});

ipcMain.handle("thread:load", (_event, id: string) => {
  return loadThread(id);
});

ipcMain.handle("thread:save", (_event, thread: Thread) => {
  saveThread(thread);
  return { success: true };
});

ipcMain.handle("thread:delete", (_event, id: string) => {
  deleteThread(id);
  return { success: true };
});

ipcMain.handle("window:hide", () => {
  if (mainWindow) {
    mainWindow.hide();
  }
});

ipcMain.handle(
  "ai:send-message",
  async (event, { threadId, messageContent }) => {
    let thread = loadThread(threadId);
    if (!thread) {
      thread = {
        id: threadId,
        title: messageContent.substring(0, 50),
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messages: [],
      };
    }

    // Update title if it's the first message and was placeholder
    if (thread.messages.length === 0) {
      thread.title = messageContent.substring(0, 50);
    }

    // Append user message
    thread.messages.push({
      role: "user",
      content: messageContent,
      timestamp: Date.now(),
    });
    thread.updatedAt = Date.now();
    saveThread(thread);

    // Send thread update to renderer
    event.sender.send("thread:updated", thread);

    try {
      const client = getPolarishClient();
      const polarishMessages = thread.messages.map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const responseStream = await client.generate({
        provider: "openai-codex",
        model: "gpt-5.4-mini",
        system: "You are a helpful, concise AI assistant.",
        messages: polarishMessages,
        stream: true,
        temperature: 0.7,
        maxRetries: 2,
      });

      let fullResponseText = "";

      for await (const chunkEvent of responseStream.events) {
        console.log("CHUNK_EVENT:", JSON.stringify(chunkEvent));
        if (chunkEvent.type === "text_delta") {
          const delta = chunkEvent.text ?? chunkEvent.delta ?? chunkEvent.content ?? "";
          fullResponseText += delta;
          event.sender.send("ai:chunk", delta);
        } else if (chunkEvent.type === "thinking_delta") {
          const thinkDelta = chunkEvent.thinking ?? chunkEvent.text ?? chunkEvent.delta ?? "";
          event.sender.send(
            "ai:thinking-chunk",
            thinkDelta,
          );
        } else if (chunkEvent.type === "error") {
          throw new Error(
            chunkEvent.error?.message || "Bridge returned error event",
          );
        }
      }

      await responseStream.final();

      // Append AI assistant response
      thread.messages.push({
        role: "assistant",
        content: fullResponseText,
        timestamp: Date.now(),
      });
      thread.updatedAt = Date.now();
      saveThread(thread);

      event.sender.send("ai:done", {
        thread,
        fullText: fullResponseText,
      });

      return { success: true };
    } catch (err: any) {
      console.error("AI error in main process:", err);
      event.sender.send("ai:error", err.message || String(err));
      return { success: false, error: err.message || String(err) };
    }
  },
);

// Setup Electron App Events
app.on("ready", () => {
  createWindow();

  // Register the global shortcut Control+K (Control+K)
  const registered = globalShortcut.register("Control+K", () => {
    if (!mainWindow) {
      createWindow();
      return;
    }

    if (mainWindow.isVisible()) {
      mainWindow.hide();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  if (!registered) {
    console.error("Failed to register global shortcut Control+K");
  }
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
