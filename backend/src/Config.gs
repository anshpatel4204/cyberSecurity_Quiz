/**
 * Config.gs: every setting you may want to change lives here.
 */
var CONFIG = {
  APP_NAME: 'MCA Cyber Practice Portal',
  VERSION: '2.0.0',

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

  // Subjects, sections and tests are not configured here: they come from content/<subject>/subject.json
  // and are built into QuestionBank.gs by tools/build-backend.mjs.

  // Google Sheet tabs and their columns (created by setup()).
  SHEETS: {
    USERS: {
      name: 'Users',
      columns: ['UserId', 'Name', 'Email', 'EmailKey', 'Role', 'Status', 'PasswordHash', 'PasswordSalt',
        'SessionVersion', 'FailedLogins', 'LockedUntil', 'CreatedAt', 'LastLoginAt']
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
    }
  }
};
