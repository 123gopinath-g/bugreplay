const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true },
    monthly: {type: Object, default: {}},
    emailAlerts:Boolean, teamPush:Boolean, alertDigest:String, alertUntil:Number,
    resetDigest: String, resetUntil: Number, lastReset: Number,
    version: {type:Number,default:0},
    passwordHash: { type: String, required: true },
    role: { type: String, default: 'developer' },
    plan: { type: String, default: 'free' },
    billing: mongoose.Schema.Types.Mixed,
    testBilling: mongoose.Schema.Types.Mixed,
    charges: {type:[mongoose.Schema.Types.Mixed],default:undefined},
  },
  { timestamps: true }
);

const projectSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true },
    apiKey: { type: String, required: true, unique: true },
    environment: { type: String, default: 'production' },
    impactRules: { type: mongoose.Schema.Types.Mixed, default: {} },
    team: mongoose.Schema.Types.Mixed,
    teamVersion: Number,
    sdkOrigin: { type: String, default: '' },
    repoUrl: { type: String, default: '' },
    ownerId: { type: String, required: true },
  },
  { timestamps: true }
);

const bugReportSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    projectId: { type: String, required: true, index: true },
    title: { type: String, required: true },
    description: { type: String, default: '' },
    severity: { type: String, enum: ['high', 'medium', 'low'], default: 'medium' },
    status: { type: String, enum: ['unresolved', 'in_progress', 'resolved', 'verified'], default: 'unresolved' },
    page: { type: String, default: '/' },
    errorMessage: { type: String, default: '' },
    source: {file:String,bindingHint:String,line:Number,column:Number,fn:String,property:String,variable:String,kind:String},
    stackTrace: { type: String, default: '' },
    sessionDigest: String,
    assignedTo: String,
    resolvedBy: mongoose.Schema.Types.Mixed,
    comments: {type:[mongoose.Schema.Types.Mixed],default:undefined},
    closedAt: Date,
    regressionOf: String,
    liveCheck: {outcome:String, checkedAt:Date, origin:String},
    fingerprint: { type: String, index: true },
    environment: {
      browser: String,
      os: String,
      viewport: String,
      userAgent: String,
      appVersion: String,
    },
    failedRequest: {
      method: String,
      url: String,
      status: Number,
      statusText: String,
      durationMs: Number,
      payload: mongoose.Schema.Types.Mixed,
      responseBody: mongoose.Schema.Types.Mixed,
    },
    consoleLogs: [
      {
        level: String,
        message: String,
        timestampMs: Number,
      },
    ],
    networkLogs: [
      {
        method: String,
        url: String,
        status: Number,
        durationMs: Number,
        timestampMs: Number,
      },
    ],
    interactions: [
      {
        type: { type: String },
        target: String,
        selector: String,
        value: String,
        x: Number,
        y: Number,
        layout: [[Number]],
        timestampMs: Number,
      },
    ],
    sessionReplayAvailable: { type: Boolean, default: true },
    replayDurationMs: { type: Number, default: 12000 },
    rrwebEvents: [mongoose.Schema.Types.Mixed],
    aiDiagnosis: mongoose.Schema.Types.Mixed,
    playwrightTest: mongoose.Schema.Types.Mixed,
    githubIssue: mongoose.Schema.Types.Mixed,
    verificationNotes: { type: String, default: '' },
    privacyMasked: { type: Boolean, default: true },
    consentGranted: { type: Boolean, default: true },
    reporter: { type: String, default: 'BugReplay SDK' },
  },
  { timestamps: true }
);

const settingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'global', unique: true },
    maskPasswords: { type: Boolean, default: true },
    maskTokens: { type: Boolean, default: true },
    maskCards: { type: Boolean, default: true },
    maskEmails: { type: Boolean, default: true },
    requireConsent: { type: Boolean, default: true },
    retentionDays: { type: Number, default: 30 },
    autoCluster: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = {
  User: mongoose.models.User || mongoose.model('User', userSchema),
  Project: mongoose.models.Project || mongoose.model('Project', projectSchema),
  BugReport: mongoose.models.BugReport || mongoose.model('BugReport', bugReportSchema),
  Settings: mongoose.models.Settings || mongoose.model('Settings', settingsSchema),
};
