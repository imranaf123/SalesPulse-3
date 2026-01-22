/**
 * SalesPulse - Firebase Configuration
 * Cloud sync layer for offline-first PWA
 * Developed by Imran
 * @version 1.0.0
 */

'use strict';

/**
 * Firebase Sync Module
 * Handles cloud synchronization with Firestore
 */
const FirebaseSync = (() => {
    // Firebase configuration
    // Replace with your own Firebase project config
    const firebaseConfig = {
        apiKey: "YOUR_API_KEY",
        authDomain: "your-project.firebaseapp.com",
        projectId: "your-project-id",
        storageBucket: "your-project.appspot.com",
        messagingSenderId: "YOUR_SENDER_ID",
        appId: "YOUR_APP_ID"
    };
    
    let db = null;
    let isInitialized = false;
    
    /**
     * Initializes Firebase
     * @returns {Promise<boolean>}
     */
    const init = async () => {
        // Check if Firebase SDK is loaded
        if (typeof firebase === 'undefined') {
            return false;
        }
        
        try {
            // Initialize Firebase app
            if (!firebase.apps.length) {
                firebase.initializeApp(firebaseConfig);
            }
            
            // Get Firestore instance
            db = firebase.firestore();
            
            // Enable offline persistence
            await db.enablePersistence({ synchronizeTabs: true }).catch(() => {
                // Persistence might already be enabled
            });
            
            isInitialized = true;
            return true;
        } catch (error) {
            isInitialized = false;
            return false;
        }
    };
    
    /**
     * Gets the sales collection reference
     * @returns {firebase.firestore.CollectionReference|null}
     */
    const getSalesCollection = () => {
        if (!db) return null;
        return db.collection('stores').doc('ch-afzal').collection('sales');
    };
    
    /**
     * Writes a single sale to Firestore
     * @param {Object} sale - Sale object
     * @returns {Promise<void>}
     */
    const writeSale = async (sale) => {
        if (!isInitialized || !navigator.onLine) return;
        
        const collection = getSalesCollection();
        if (!collection) return;
        
        try {
            await collection.doc(sale.id).set({
                ...sale,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true });
        } catch (error) {
            throw error;
        }
    };
    
    /**
     * Batch writes multiple sales to Firestore
     * Max 500 operations per batch
     * @param {Array<Object>} sales - Array of sale objects
     * @returns {Promise<void>}
     */
    const batchWrite = async (sales) => {
        if (!isInitialized || !navigator.onLine || sales.length === 0) return;
        
        const collection = getSalesCollection();
        if (!collection) return;
        
        try {
            // Split into batches of 500
            const batchSize = 500;
            const batches = [];
            
            for (let i = 0; i < sales.length; i += batchSize) {
                const batchSales = sales.slice(i, i + batchSize);
                const batch = db.batch();
                
                batchSales.forEach(sale => {
                    const docRef = collection.doc(sale.id);
                    batch.set(docRef, {
                        ...sale,
                        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
                    }, { merge: true });
                });
                
                batches.push(batch.commit());
            }
            
            await Promise.all(batches);
        } catch (error) {
            throw error;
        }
    };
    
    /**
     * Deletes a sale from Firestore
     * @param {string} saleId - Sale ID to delete
     * @returns {Promise<void>}
     */
    const deleteSale = async (saleId) => {
        if (!isInitialized || !navigator.onLine) return;
        
        const collection = getSalesCollection();
        if (!collection) return;
        
        try {
            await collection.doc(saleId).delete();
        } catch (error) {
            throw error;
        }
    };
    
    /**
     * Fetches all sales from Firestore
     * Server-wins conflict resolution
     * @returns {Promise<Array<Object>>}
     */
    const fetchAllSales = async () => {
        if (!isInitialized || !navigator.onLine) return [];
        
        const collection = getSalesCollection();
        if (!collection) return [];
        
        try {
            const snapshot = await collection.orderBy('timestamp', 'desc').get();
            return snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data(),
                synced: true
            }));
        } catch (error) {
            return [];
        }
    };
    
    /**
     * Fetches sales updated since a timestamp
     * @param {number} since - Timestamp in milliseconds
     * @returns {Promise<Array<Object>>}
     */
    const fetchUpdatedSales = async (since) => {
        if (!isInitialized || !navigator.onLine) return [];
        
        const collection = getSalesCollection();
        if (!collection) return [];
        
        try {
            const sinceDate = new Date(since);
            const snapshot = await collection
                .where('updatedAt', '>', sinceDate)
                .get();
            
            return snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data(),
                synced: true
            }));
        } catch (error) {
            return [];
        }
    };
    
    /**
     * Sets up real-time listener (disabled by default)
     * Use manual refresh instead for better performance
     * @param {Function} callback - Callback for changes
     * @returns {Function|null} Unsubscribe function
     */
    const setupRealtimeListener = (callback) => {
        if (!isInitialized) return null;
        
        const collection = getSalesCollection();
        if (!collection) return null;
        
        return collection.onSnapshot(snapshot => {
            const changes = snapshot.docChanges().map(change => ({
                type: change.type,
                data: {
                    id: change.doc.id,
                    ...change.doc.data(),
                    synced: true
                }
            }));
            
            callback(changes);
        }, error => {
            // Silent error handling
        });
    };
    
    /**
     * Checks Firebase connection status
     * @returns {boolean}
     */
    const isConnected = () => {
        return isInitialized && navigator.onLine;
    };
    
    // Auto-initialize when script loads
    init().catch(() => {
        // Firebase not available, app will work offline
    });
    
    // Public API
    return {
        init,
        writeSale,
        batchWrite,
        deleteSale,
        fetchAllSales,
        fetchUpdatedSales,
        setupRealtimeListener,
        isConnected
    };
})();

// Expose to global scope
window.FirebaseSync = FirebaseSync;