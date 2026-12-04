/**
 * Config.gs: every setting you may want to change lives here.
 */
var CONFIG = {
  APP_NAME: 'MCA Cyber Practice Portal',
  VERSION: '2.1.0',

  // The public website (GitHub Pages). Used for the "Open the portal" button in announcement emails.
  SITE_URL: 'https://anshpatel4204.github.io/cyberSecurity_Quiz/',

  // Accounts created with these emails become admins (can open the admin panel).
  // You can also change the Role column in the Users sheet to "admin" later.
  ADMIN_EMAILS: ['anshpatel4204@gmail.com'],

  // Only these email providers can register. Anything else (including temp-mail
  // services) is rejected. Add your college domain here if it has one, e.g. 'ljku.edu.in'.
  ALLOWED_EMAIL_DOMAINS: [
    'gmail.com', 'googlemail.com',
    'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'outlook.in', 'hotmail.co.in', 'live.in',
    'yahoo.com', 'yahoo.in', 'yahoo.co.in', 'ymail.com', 'rocketmail.com',
    'icloud.com', 'me.com', 'mac.com'
  ],

  OTP: {
    VALID_SECONDS: 600,          // code expires after 10 minutes
    MAX_VERIFY_TRIES: 5,         // wrong codes before a new code is needed
    PER_EMAIL_PER_10_MIN: 3,     // codes one email can request in 10 minutes
    GLOBAL_PER_HOUR: 60          // protects the daily Gmail quota (100/day on free accounts)
  },

  AUTH: {
    SESSION_DAYS: 7,             // stay logged in for 7 days
    PBKDF2_ITERATIONS: 10000,    // password hashing work factor
    MAX_FAILED_LOGINS: 5,        // wrong passwords before a temporary lock
    LOCK_MINUTES: 15,
    PASSWORD_MIN_LENGTH: 8
  },

  QUIZ: {
    LATE_GRACE_SECONDS: 300      // submissions later than time limit + 5 min are marked "late"
  },

  // A subject shows a "New" badge and a dashboard banner for this many days after the
  // "addedOn" date in its subject.json.
  NEW_SUBJECT_DAYS: 14,

  // Study material: the MCQ Book PDFs are kept in a private Google Drive folder with this exact name.
  // Create the folder once and upload content/<subject>/<studyPdf> files into it (see docs/DEPLOYMENT.md).
  STUDY: {
    FOLDER_NAME: 'MCA Cyber Practice Portal - Study PDFs',
    DOWNLOADS_PER_10_MIN: 10,    // per student
    MAX_PDF_BYTES: 15 * 1024 * 1024
  },

  // Announcement emails (admin panel → Announcements). Free Gmail accounts can email
  // 100 people a day from Apps Script; sign-up and password-reset codes use the same limit.
  ANNOUNCE: {
    RESERVE_FOR_CODES: 20,       // emails per day always kept free for sign-up / reset codes
    MAX_PER_RUN: 80,             // most emails one background run sends
    RUN_EVERY_MINUTES: 10,       // how often the background sender runs while emails are waiting (1, 5, 10, 15 or 30)
    TITLE_MAX: 120,
    MESSAGE_MAX: 2000
  },

  // Subjects, sections and tests are not configured here: they come from content/<subject>/subject.json
  // and are built into QuestionBank.gs by tools/build-backend.mjs.

  // Google Sheet tabs and their columns (created by setup()).
  SHEETS: {
    USERS: {
      name: 'Users',
      columns: ['UserId', 'Name', 'Email', 'EmailKey', 'Role', 'Status', 'PasswordHash', 'PasswordSalt',
        'SessionVersion', 'FailedLogins', 'LockedUntil', 'CreatedAt', 'LastLoginAt', 'EmailUpdates']
    },
    ATTEMPTS: {
      name: 'Attempts',
      columns: ['AttemptId', 'UserId', 'Name', 'Email', 'Subject', 'Section', 'TestId', 'TestTitle', 'AttemptNo',
        'Score', 'Total', 'Percent', 'UnitScores', 'TimeTakenSec', 'StartedAt', 'SubmittedAt', 'Status']
    },
    ANSWERS: {
      name: 'Answers',
      columns: ['AttemptId', 'UserId', 'Subject', 'TestId', 'QuestionId', 'Unit', 'Chosen', 'Correct', 'IsCorrect', 'SubmittedAt']
    },
    AUDIT: {
      name: 'AuditLog',
      columns: ['Timestamp', 'Email', 'Event', 'Detail']
    },
    ANNOUNCEMENTS: {
      name: 'Announcements',
      columns: ['AnnouncementId', 'CreatedAt', 'CreatedBy', 'Topic', 'Title', 'Message', 'Status',
        'Recipients', 'Sent', 'Failed', 'Skipped', 'FinishedAt']
    },
    OUTBOX: {
      name: 'Outbox',
      columns: ['AnnouncementId', 'UserId', 'Name', 'Email', 'Status', 'QueuedAt', 'SentAt', 'Error']
    }
  }
};
