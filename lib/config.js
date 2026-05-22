import fs from 'fs';
import path from 'path';
import os from 'os';

const CONFIG_DIR = path.join(os.homedir(), '.banco-sync-cli');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

function ensureConfigDir() {
  if (!fs.existsSync(CONFIG_DIR)) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
  }
}

/**
 * Loads the global configuration store.
 * @returns {Object} The complete config store.
 */
function loadStore() {
  ensureConfigDir();
  if (!fs.existsSync(CONFIG_FILE)) {
    return {};
  }
  try {
    const data = fs.readFileSync(CONFIG_FILE, 'utf-8');
    return JSON.parse(data);
  } catch (error) {
    console.error('Erro ao ler o arquivo de configuração:', error.message);
    return {};
  }
}

/**
 * Saves the global configuration store.
 * @param {Object} store The complete config store.
 */
function saveStore(store) {
  ensureConfigDir();
  try {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(store, null, 2), 'utf-8');
  } catch (error) {
    console.error('Erro ao gravar o arquivo de configuração:', error.message);
  }
}

/**
 * Loads configuration specifically for the current working directory.
 * @returns {Object|null} The configuration for the current project, or null if it doesn't exist.
 */
export function getConfig() {
  const cwd = process.cwd();
  const store = loadStore();
  return store[cwd] || null;
}

/**
 * Saves or updates configuration for the current working directory.
 * @param {Object} projectConfig The config object to save.
 */
export function saveConfig(projectConfig) {
  const cwd = process.cwd();
  const store = loadStore();
  
  // Merge if exists, otherwise write new
  store[cwd] = {
    ...(store[cwd] || {}),
    ...projectConfig
  };
  
  saveStore(store);
}
