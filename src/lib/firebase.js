import { initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'
import { getStorage } from 'firebase/storage'
import { getFunctions } from 'firebase/functions'

const firebaseConfig = {
  apiKey: 'AIzaSyBejTNm93BZEPbIAfTBor8_HiBC0zRrAVg',
  authDomain: 'aydata.firebaseapp.com',
  projectId: 'aydata',
  storageBucket: 'aydata.firebasestorage.app',
  messagingSenderId: '1088443317009',
  appId: '1:1088443317009:web:a0b114a42aa5cb8f03eab0',
  measurementId: 'G-JTN58VCPVR',
}

export const app = initializeApp(firebaseConfig)
export const auth = getAuth(app)
export const db = getFirestore(app)
export const storage = getStorage(app)
export const functions = getFunctions(app)
