const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');

/**
 * Zero-config persistent JSON file store.
 * Automatically used when MONGODB_URI is not set or MongoDB is unreachable,
 * so BugReplay runs immediately inside VS Code without external DB setup.
 */
function ensureDir(filePath) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function emptyState() {
  return {
    users: [],
    projects: [],
    bugs: [],
    settings: {
      key: 'global',
      maskPasswords: true,
      maskTokens: true,
      maskCards: true,
      maskEmails: true,
      requireConsent: true,
      retentionDays: 30,
      autoCluster: true,
      updatedAt: new Date().toISOString(),
    },
  };
}

class LocalStore {
  constructor(filePath = config.localDbPath) {
    this.filePath = filePath;
    this.data = emptyState();
    this.load();
  }

  load() {
    ensureDir(this.filePath);
    if (fs.existsSync(this.filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        this.data = { ...emptyState(), ...parsed };
      } catch {
        throw new Error('Database unreadable. Original preserved. Check the file or restore a backup.');
      }
    } else {
      this.save();
    }
  }

  save() {
    ensureDir(this.filePath);
    const temp=this.filePath+'.tmp-'+process.pid;
    fs.writeFileSync(temp,JSON.stringify(this.data),{mode:0o600});
    fs.renameSync(temp,this.filePath);
  }

  newId() {
    return crypto.randomBytes(12).toString('hex');
  }
}

module.exports = { LocalStore };
