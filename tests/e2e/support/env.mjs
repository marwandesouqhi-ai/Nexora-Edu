// "demo-*" projects are emulator-only: the Firebase tools refuse to reach any real resource with them.
export const PROJECT_ID = 'demo-nexora';
export const DATABASE_ID = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
export const REGION = 'europe-west2';
export const EMU = { auth: '127.0.0.1:9099', firestore: '127.0.0.1:8086', functions: '127.0.0.1:5001', storage: '127.0.0.1:9199' };
export const APPS = { teacher: 'http://localhost:5183', admin: 'http://localhost:5184', student: 'http://localhost:5185' };
export const PASSWORD = 'E2e-Test!2345';
export const PREFIX = 'e2e_test_';
