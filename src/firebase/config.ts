import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getDatabase } from 'firebase/database';

// Connected directly to the user's Firebase project (from google-services_24d06a5d.json)
export const firebaseConfig = {
  apiKey: 'AIzaSyBCXC8Lgh41BF9w8lsZ67Ko1xicSn9mz5A',
  authDomain: 'game-survival-f990d.firebaseapp.com',
  databaseURL:
    'https://game-survival-f990d-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'game-survival-f990d',
  storageBucket: 'game-survival-f990d.firebasestorage.app',
  messagingSenderId: '159703887046',
  appId: '1:159703887046:android:37ab10a08e9fde6bc67bc7',
};

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const rtdb = getDatabase(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
