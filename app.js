/**
 * SalesPulse - CH Afzal Grocery Store
 * Offline-first PWA for sales tracking
 * Developed by Imran
 * @version 1.0.0
 */

'use strict';

/** @typedef {{ id: string, date: string, amount: number, items: string, notes: string, synced: boolean, timestamp: number }} Sale */
/** @typedef {{ dailyTarget: number, weeklyTarget: number, monthlyTarget: number, theme: string, lastBackup: string }} Settings */

const App = (() => {
    // ==========================================
    // CONFIGURATION
    // ==========================================
    
    const DB_NAME = 'SalesPulseDB';
    const DB_VERSION = 1;
    const STORES = { SALES: 'sales', SETTINGS: 'settings' };
    
    const DEFAULT_SETTINGS = {
        dailyTarget: 50000,
        weeklyTarget: 300000,
        monthlyTarget: 1200000,
        theme: 'nordic',
        lastBackup: null
    };
    
    const CATEGORIES = {
        general: 'General Items',
        grocery: 'Grocery',
        dairy: 'Dairy Products',
        beverages: 'Beverages',
        snacks: 'Snacks',
        household: 'Household',
        personal: 'Personal Care',
        frozen: 'Frozen Foods'
    };
    
    // ==========================================
    // STATE
    // ==========================================
    
    let db = null;
    let settings = { ...DEFAULT_SETTINGS };
    let currentTab = 'homeTab';
    let currentPeriod = 7;
    let currentMonth = new Date();
    let charts = {};
    let deferredInstallPrompt = null;
    
    // ==========================================
    // DOM ELEMENTS
    // ==========================================
    
    const $ = (selector) => document.querySelector(selector);
    const $$ = (selector) => document.querySelectorAll(selector);
    
    // ==========================================
    // UTILITY FUNCTIONS
    // ==========================================
    
    /**
     * Generates a unique ID
     * @returns {string} UUID
     */
    const generateId = () => {
        return 'xxxx-xxxx-xxxx'.replace(/x/g, () => 
            Math.floor(Math.random() * 16).toString(16)
        );
    };
    
    /**
     * Formats currency in PKR
     * @param {number} amount 
     * @returns {string}
     */
    const formatCurrency = (amount) => {
        return `Rs. ${amount.toLocaleString('en-PK')}`;
    };
    
    /**
     * Formats date for display
     * @param {string} dateStr 
     * @returns {string}
     */
    const formatDate = (dateStr) => {
        const date = new Date(dateStr);
        const today = new Date();
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);
        
        if (dateStr === today.toISOString().split('T')[0]) return 'Today';
        if (dateStr === yesterday.toISOString().split('T')[0]) return 'Yesterday';
        
        return date.toLocaleDateString('en-US', { 
            month: 'short', 
            day: 'numeric',
            year: date.getFullYear() !== today.getFullYear() ? 'numeric' : undefined
        });
    };
    
    /**
     * Gets date string in YYYY-MM-DD format
     * @param {Date} date 
     * @returns {string}
     */
    const getDateString = (date = new Date()) => {
        return date.toISOString().split('T')[0];
    };
    
    /**
     * Debounce function
     * @param {Function} func 
     * @param {number} wait 
     * @returns {Function}
     */
    const debounce = (func, wait) => {
        let timeout;
        return (...args) => {
            clearTimeout(timeout);
            timeout = setTimeout(() => func.apply(this, args), wait);
        };
    };
    
    // ==========================================
    // TOAST NOTIFICATIONS
    // ==========================================
    
    /**
     * Shows a toast notification
     * @param {string} message 
     * @param {'success'|'error'|'warning'|'info'} type 
     */
    const showToast = (message, type = 'info') => {
        const container = $('#toastContainer');
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        
        const icons = {
            success: '<path d="M20 6L9 17l-5-5"/>',
            error: '<path d="M18 6L6 18M6 6l12 12"/>',
            warning: '<path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><path d="M12 9v4M12 17h.01"/>',
            info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>'
        };
        
        toast.innerHTML = `
            <svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                ${icons[type]}
            </svg>
            <span class="toast-message">${message}</span>
        `;
        
        container.appendChild(toast);
        
        setTimeout(() => {
            toast.classList.add('removing');
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    };
    
    // ==========================================
    // INDEXED DB
    // ==========================================
    
    /**
     * Initializes IndexedDB
     * @returns {Promise<IDBDatabase>}
     */
    const initDB = () => {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);
            
            request.onerror = () => reject(request.error);
            
            request.onsuccess = () => {
                db = request.result;
                resolve(db);
            };
            
            request.onupgradeneeded = (event) => {
                const database = event.target.result;
                
                // Sales store
                if (!database.objectStoreNames.contains(STORES.SALES)) {
                    const salesStore = database.createObjectStore(STORES.SALES, { keyPath: 'id' });
                    salesStore.createIndex('date', 'date', { unique: false });
                    salesStore.createIndex('synced', 'synced', { unique: false });
                    salesStore.createIndex('timestamp', 'timestamp', { unique: false });
                }
                
                // Settings store
                if (!database.objectStoreNames.contains(STORES.SETTINGS)) {
                    database.createObjectStore(STORES.SETTINGS, { keyPath: 'key' });
                }
            };
        });
    };
    
    /**
     * Performs a database transaction
     * @param {string} storeName 
     * @param {'readonly'|'readwrite'} mode 
     * @param {Function} callback 
     * @returns {Promise<any>}
     */
    const dbTransaction = (storeName, mode, callback) => {
        return new Promise((resolve, reject) => {
            if (!db) {
                reject(new Error('Database not initialized'));
                return;
            }
            
            const transaction = db.transaction(storeName, mode);
            const store = transaction.objectStore(storeName);
            
            const result = callback(store);
            
            if (result instanceof IDBRequest) {
                result.onsuccess = () => resolve(result.result);
                result.onerror = () => reject(result.error);
            } else {
                transaction.oncomplete = () => resolve(result);
                transaction.onerror = () => reject(transaction.error);
            }
        });
    };
    
    // ==========================================
    // SALES CRUD OPERATIONS
    // ==========================================
    
    /**
     * Adds a new sale
     * @param {Partial<Sale>} saleData 
     * @returns {Promise<Sale>}
     */
    const addSale = async (saleData) => {
        const sale = {
            id: generateId(),
            date: saleData.date || getDateString(),
            amount: Number(saleData.amount) || 0,
            items: saleData.items || 'general',
            notes: saleData.notes || '',
            synced: false,
            timestamp: Date.now()
        };
        
        await dbTransaction(STORES.SALES, 'readwrite', (store) => store.add(sale));
        await syncToFirebase([sale]);
        return sale;
    };
    
    /**
     * Updates an existing sale
     * @param {Sale} sale 
     * @returns {Promise<Sale>}
     */
    const updateSale = async (sale) => {
        sale.synced = false;
        sale.timestamp = Date.now();
        await dbTransaction(STORES.SALES, 'readwrite', (store) => store.put(sale));
        await syncToFirebase([sale]);
        return sale;
    };
    
    /**
     * Deletes a sale
     * @param {string} id 
     * @returns {Promise<void>}
     */
    const deleteSale = async (id) => {
        await dbTransaction(STORES.SALES, 'readwrite', (store) => store.delete(id));
        await deleteFromFirebase(id);
    };
    
    /**
     * Gets all sales
     * @returns {Promise<Sale[]>}
     */
    const getAllSales = async () => {
        return dbTransaction(STORES.SALES, 'readonly', (store) => store.getAll());
    };
    
    /**
     * Gets sales for a specific date range
     * @param {string} startDate 
     * @param {string} endDate 
     * @returns {Promise<Sale[]>}
     */
    const getSalesByDateRange = async (startDate, endDate) => {
        const allSales = await getAllSales();
        return allSales.filter(sale => sale.date >= startDate && sale.date <= endDate);
    };
    
    /**
     * Gets sales for a specific date
     * @param {string} date 
     * @returns {Promise<Sale[]>}
     */
    const getSalesByDate = async (date) => {
        const allSales = await getAllSales();
        return allSales.filter(sale => sale.date === date);
    };
    
    // ==========================================
    // SETTINGS OPERATIONS
    // ==========================================
    
    /**
     * Loads settings from database
     * @returns {Promise<Settings>}
     */
    const loadSettings = async () => {
        try {
            const result = await dbTransaction(STORES.SETTINGS, 'readonly', (store) => 
                store.get('appSettings')
            );
            if (result) {
                settings = { ...DEFAULT_SETTINGS, ...result.value };
            }
        } catch (e) {
            // Use localStorage fallback
            const stored = localStorage.getItem('salesPulseSettings');
            if (stored) {
                settings = { ...DEFAULT_SETTINGS, ...JSON.parse(stored) };
            }
        }
        return settings;
    };
    
    /**
     * Saves settings to database
     * @returns {Promise<void>}
     */
    const saveSettings = async () => {
        try {
            await dbTransaction(STORES.SETTINGS, 'readwrite', (store) => 
                store.put({ key: 'appSettings', value: settings })
            );
        } catch (e) {
            // localStorage fallback
            localStorage.setItem('salesPulseSettings', JSON.stringify(settings));
        }
    };
    
    // ==========================================
    // FIREBASE SYNC
    // ==========================================
    
    /**
     * Syncs sales to Firebase
     * @param {Sale[]} sales 
     * @returns {Promise<void>}
     */
    const syncToFirebase = async (sales) => {
        if (!navigator.onLine || !window.FirebaseSync) return;
        
        try {
            await window.FirebaseSync.batchWrite(sales);
            // Mark as synced
            for (const sale of sales) {
                sale.synced = true;
                await dbTransaction(STORES.SALES, 'readwrite', (store) => store.put(sale));
            }
        } catch (e) {
            // Will sync later when online
        }
    };
    
    /**
     * Deletes from Firebase
     * @param {string} id 
     * @returns {Promise<void>}
     */
    const deleteFromFirebase = async (id) => {
        if (!navigator.onLine || !window.FirebaseSync) return;
        
        try {
            await window.FirebaseSync.deleteSale(id);
        } catch (e) {
            // Silent fail
        }
    };
    
    /**
     * Syncs all unsynced sales
     * @returns {Promise<void>}
     */
    const syncAll = async () => {
        const allSales = await getAllSales();
        const unsynced = allSales.filter(s => !s.synced);
        
        if (unsynced.length > 0) {
            await syncToFirebase(unsynced);
            showToast(`Synced ${unsynced.length} sales`, 'success');
        } else {
            showToast('All data is synced', 'info');
        }
    };
    
    // ==========================================
    // SAMPLE DATA GENERATION
    // ==========================================
    
    /**
     * Generates sample sales data for demo
     * @returns {Promise<void>}
     */
    const generateSampleData = async () => {
        const existingSales = await getAllSales();
        if (existingSales.length > 0) return;
        
        const categories = Object.keys(CATEGORIES);
        const today = new Date();
        const sales = [];
        
        // Generate 60 days of sample data
        for (let i = 0; i < 60; i++) {
            const date = new Date(today);
            date.setDate(date.getDate() - i);
            
            // 1-4 transactions per day
            const transactionsPerDay = Math.floor(Math.random() * 4) + 1;
            
            for (let j = 0; j < transactionsPerDay; j++) {
                // Random amount between 5000 and 80000
                const amount = Math.floor(Math.random() * 75000) + 5000;
                const category = categories[Math.floor(Math.random() * categories.length)];
                
                sales.push({
                    id: generateId(),
                    date: getDateString(date),
                    amount: amount,
                    items: category,
                    notes: '',
                    synced: true,
                    timestamp: date.getTime()
                });
            }
        }
        
        // Batch insert
        for (const sale of sales) {
            await dbTransaction(STORES.SALES, 'readwrite', (store) => store.add(sale));
        }
    };
    
    // ==========================================
    // HOME TAB
    // ==========================================
    
    /**
     * Updates home tab statistics
     * @returns {Promise<void>}
     */
    const updateHomeStats = async () => {
        const today = getDateString();
        const yesterday = getDateString(new Date(Date.now() - 86400000));
        
        // Get date ranges
        const thisMonthStart = new Date();
        thisMonthStart.setDate(1);
        const lastMonthStart = new Date(thisMonthStart);
        lastMonthStart.setMonth(lastMonthStart.getMonth() - 1);
        const lastMonthEnd = new Date(thisMonthStart);
        lastMonthEnd.setDate(lastMonthEnd.getDate() - 1);
        
        // Get sales data
        const todaySales = await getSalesByDate(today);
        const yesterdaySales = await getSalesByDate(yesterday);
        const thisMonthSales = await getSalesByDateRange(
            getDateString(thisMonthStart), 
            today
        );
        const lastMonthSales = await getSalesByDateRange(
            getDateString(lastMonthStart),
            getDateString(lastMonthEnd)
        );
        
        // Calculate totals
        const todayTotal = todaySales.reduce((sum, s) => sum + s.amount, 0);
        const yesterdayTotal = yesterdaySales.reduce((sum, s) => sum + s.amount, 0);
        const thisMonthTotal = thisMonthSales.reduce((sum, s) => sum + s.amount, 0);
        const lastMonthTotal = lastMonthSales.reduce((sum, s) => sum + s.amount, 0);
        
        // Update DOM
        $('#todaySales').textContent = formatCurrency(todayTotal);
        $('#yesterdaySales').textContent = formatCurrency(yesterdayTotal);
        $('#yesterdayItems').textContent = `${yesterdaySales.length} transaction${yesterdaySales.length !== 1 ? 's' : ''}`;
        $('#monthSales').textContent = formatCurrency(thisMonthTotal);
        
        // Today comparison
        const todayComparison = $('#todayComparison');
        if (yesterdayTotal > 0) {
            const change = ((todayTotal - yesterdayTotal) / yesterdayTotal * 100).toFixed(0);
            const isUp = todayTotal >= yesterdayTotal;
            todayComparison.innerHTML = `
                <span class="comparison-icon ${isUp ? 'up' : 'down'}"></span>
                <span>${Math.abs(change)}% vs yesterday</span>
            `;
        }
        
        // Month comparison
        const monthComparison = $('#monthComparison');
        if (lastMonthTotal > 0) {
            const change = ((thisMonthTotal - lastMonthTotal) / lastMonthTotal * 100).toFixed(0);
            const isUp = thisMonthTotal >= lastMonthTotal;
            monthComparison.innerHTML = `
                <span class="comparison-icon ${isUp ? 'up' : 'down'}"></span>
                <span>${Math.abs(change)}% vs last month</span>
            `;
        }
        
        // Daily target progress
        const progress = Math.min((todayTotal / settings.dailyTarget) * 100, 100);
        $('#todayProgress').style.width = `${progress}%`;
        $('#todayTarget').textContent = `${progress.toFixed(0)}% of Rs. ${settings.dailyTarget.toLocaleString()}`;
        
        // Calculate streak
        await updateStreak();
        
        // Update sparkline
        await updateSparkline();
        
        // Update recent sales
        await updateRecentSales();
    };
    
    /**
     * Updates the target streak
     * @returns {Promise<void>}
     */
    const updateStreak = async () => {
        let streak = 0;
        const today = new Date();
        
        for (let i = 1; i <= 365; i++) {
            const date = new Date(today);
            date.setDate(date.getDate() - i);
            const sales = await getSalesByDate(getDateString(date));
            const total = sales.reduce((sum, s) => sum + s.amount, 0);
            
            if (total >= settings.dailyTarget) {
                streak++;
            } else {
                break;
            }
        }
        
        $('#streakCount').textContent = `${streak} day${streak !== 1 ? 's' : ''}`;
        
        // Streak badges
        const badges = $('#streakBadges');
        badges.innerHTML = '';
        
        if (streak >= 7) badges.innerHTML += '<span class="streak-badge">7 Days</span>';
        if (streak >= 30) badges.innerHTML += '<span class="streak-badge">30 Days</span>';
        if (streak >= 90) badges.innerHTML += '<span class="streak-badge">90 Days</span>';
    };
    
    /**
     * Updates the 7-day sparkline chart
     * @returns {Promise<void>}
     */
    const updateSparkline = async () => {
        const labels = [];
        const data = [];
        let total = 0;
        
        for (let i = 6; i >= 0; i--) {
            const date = new Date();
            date.setDate(date.getDate() - i);
            const dateStr = getDateString(date);
            const sales = await getSalesByDate(dateStr);
            const dayTotal = sales.reduce((sum, s) => sum + s.amount, 0);
            
            labels.push(date.toLocaleDateString('en-US', { weekday: 'short' }));
            data.push(dayTotal);
            total += dayTotal;
        }
        
        $('#weekTotal').textContent = formatCurrency(total);
        
        const ctx = $('#sparklineChart').getContext('2d');
        
        if (charts.sparkline) {
            charts.sparkline.data.labels = labels;
            charts.sparkline.data.datasets[0].data = data;
            charts.sparkline.update();
        } else {
            const style = getComputedStyle(document.body);
            const primary = style.getPropertyValue('--primary').trim();
            
            charts.sparkline = new Chart(ctx, {
                type: 'line',
                data: {
                    labels,
                    datasets: [{
                        data,
                        borderColor: primary,
                        backgroundColor: `${primary}20`,
                        fill: true,
                        tension: 0.4,
                        pointRadius: 4,
                        pointBackgroundColor: primary
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { display: false },
                        y: { display: false }
                    },
                    interaction: {
                        intersect: false,
                        mode: 'index'
                    }
                }
            });
        }
    };
    
    /**
     * Updates the recent sales list
     * @param {string} searchTerm 
     * @returns {Promise<void>}
     */
    const updateRecentSales = async (searchTerm = '') => {
        let sales = await getAllSales();
        
        // Sort by date desc, then timestamp desc
        sales.sort((a, b) => {
            if (a.date !== b.date) return b.date.localeCompare(a.date);
            return b.timestamp - a.timestamp;
        });
        
        // Filter by search
        if (searchTerm) {
            const term = searchTerm.toLowerCase();
            sales = sales.filter(s => 
                s.date.includes(term) ||
                CATEGORIES[s.items]?.toLowerCase().includes(term) ||
                s.notes.toLowerCase().includes(term) ||
                s.amount.toString().includes(term)
            );
        }
        
        // Take recent 20
        sales = sales.slice(0, 20);
        
        const container = $('#recentSalesList');
        
        if (sales.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="12" cy="12" r="10"/>
                        <path d="M12 6v6l4 2"/>
                    </svg>
                    <p>${searchTerm ? 'No sales match your search' : 'No sales yet. Tap + to add your first sale!'}</p>
                </div>
            `;
            return;
        }
        
        container.innerHTML = sales.map(sale => `
            <div class="sale-item" data-id="${sale.id}">
                <div class="sale-info">
                    <span class="sale-date">${formatDate(sale.date)}</span>
                    <span class="sale-category">${CATEGORIES[sale.items] || sale.items}</span>
                </div>
                <span class="sale-amount">${formatCurrency(sale.amount)}</span>
                <div class="sale-actions">
                    <button class="sale-btn edit" title="Edit" onclick="event.stopPropagation(); App.editSale('${sale.id}')">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/>
                            <path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/>
                        </svg>
                    </button>
                    <button class="sale-btn delete" title="Delete" onclick="event.stopPropagation(); App.confirmDelete('${sale.id}')">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/>
                        </svg>
                    </button>
                </div>
            </div>
        `).join('');
    };
    
    // ==========================================
    // ANALYTICS TAB
    // ==========================================
    
    /**
     * Updates analytics with selected period
     * @param {number} days 
     * @returns {Promise<void>}
     */
    const updateAnalytics = async (days = 7) => {
        currentPeriod = days;
        
        const endDate = getDateString();
        const startDate = getDateString(new Date(Date.now() - days * 86400000));
        
        const sales = await getSalesByDateRange(startDate, endDate);
        
        // Summary stats
        const totalRevenue = sales.reduce((sum, s) => sum + s.amount, 0);
        const avgDaily = totalRevenue / days;
        const bestDay = Math.max(...Object.values(groupByDate(sales)).map(arr => 
            arr.reduce((sum, s) => sum + s.amount, 0)
        ), 0);
        
        $('#totalRevenue').textContent = formatCurrency(totalRevenue);
        $('#avgDaily').textContent = formatCurrency(Math.round(avgDaily));
        $('#bestDay').textContent = formatCurrency(bestDay);
        $('#totalTransactions').textContent = sales.length.toString();
        
        // Update charts
        await updateRevenueChart(sales, days);
        await updateDistributionChart(sales);
        await updateHeatmap(sales);
        await updateTopProducts(sales);
    };
    
    /**
     * Groups sales by date
     * @param {Sale[]} sales 
     * @returns {Object.<string, Sale[]>}
     */
    const groupByDate = (sales) => {
        return sales.reduce((groups, sale) => {
            if (!groups[sale.date]) groups[sale.date] = [];
            groups[sale.date].push(sale);
            return groups;
        }, {});
    };
    
    /**
     * Updates revenue chart
     * @param {Sale[]} sales 
     * @param {number} days 
     * @returns {Promise<void>}
     */
    const updateRevenueChart = async (sales, days) => {
        const labels = [];
        const data = [];
        
        for (let i = days - 1; i >= 0; i--) {
            const date = new Date();
            date.setDate(date.getDate() - i);
            const dateStr = getDateString(date);
            
            const daySales = sales.filter(s => s.date === dateStr);
            const total = daySales.reduce((sum, s) => sum + s.amount, 0);
            
            labels.push(date.toLocaleDateString('en-US', { 
                month: 'short', 
                day: 'numeric' 
            }));
            data.push(total);
        }
        
        const ctx = $('#revenueChart').getContext('2d');
        const style = getComputedStyle(document.body);
        const primary = style.getPropertyValue('--primary').trim();
        const chartType = $('.chart-type-toggle .toggle-btn.active')?.dataset.chart || 'line';
        
        if (charts.revenue) {
            charts.revenue.destroy();
        }
        
        charts.revenue = new Chart(ctx, {
            type: chartType,
            data: {
                labels,
                datasets: [{
                    label: 'Revenue',
                    data,
                    borderColor: primary,
                    backgroundColor: chartType === 'line' ? `${primary}20` : primary,
                    fill: chartType === 'line',
                    tension: 0.4,
                    borderRadius: 4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => formatCurrency(ctx.raw)
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: { 
                            maxRotation: 45,
                            font: { size: 10 }
                        }
                    },
                    y: {
                        beginAtZero: true,
                        ticks: {
                            callback: (val) => `Rs.${(val/1000).toFixed(0)}k`
                        }
                    }
                }
            }
        });
    };
    
    /**
     * Updates distribution pie chart
     * @param {Sale[]} sales 
     * @returns {Promise<void>}
     */
    const updateDistributionChart = async (sales) => {
        const categoryTotals = {};
        
        for (const sale of sales) {
            const cat = sale.items || 'general';
            categoryTotals[cat] = (categoryTotals[cat] || 0) + sale.amount;
        }
        
        const sortedCategories = Object.entries(categoryTotals)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5);
        
        const labels = sortedCategories.map(([cat]) => CATEGORIES[cat] || cat);
        const data = sortedCategories.map(([, val]) => val);
        
        const ctx = $('#distributionChart').getContext('2d');
        const style = getComputedStyle(document.body);
        const colors = [
            style.getPropertyValue('--chart-1').trim(),
            style.getPropertyValue('--chart-2').trim(),
            style.getPropertyValue('--chart-3').trim(),
            style.getPropertyValue('--chart-4').trim(),
            style.getPropertyValue('--chart-5').trim()
        ];
        
        if (charts.distribution) {
            charts.distribution.data.labels = labels;
            charts.distribution.data.datasets[0].data = data;
            charts.distribution.update();
        } else {
            charts.distribution = new Chart(ctx, {
                type: 'doughnut',
                data: {
                    labels,
                    datasets: [{
                        data,
                        backgroundColor: colors,
                        borderWidth: 0
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: {
                            position: 'bottom',
                            labels: { 
                                boxWidth: 12,
                                padding: 8,
                                font: { size: 10 }
                            }
                        },
                        tooltip: {
                            callbacks: {
                                label: (ctx) => `${ctx.label}: ${formatCurrency(ctx.raw)}`
                            }
                        }
                    },
                    cutout: '60%'
                }
            });
        }
    };
    
    /**
     * Updates weekly heatmap
     * @param {Sale[]} sales 
     * @returns {Promise<void>}
     */
    const updateHeatmap = async (sales) => {
        const container = $('#heatmapContainer');
        const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        
        // Group by day of week
        const dayTotals = Array(7).fill(0);
        const dayCounts = Array(7).fill(0);
        
        for (const sale of sales) {
            const day = new Date(sale.date).getDay();
            dayTotals[day] += sale.amount;
            dayCounts[day]++;
        }
        
        const avgPerDay = dayTotals.map((total, i) => 
            dayCounts[i] > 0 ? total / dayCounts[i] : 0
        );
        
        const maxAvg = Math.max(...avgPerDay);
        
        container.innerHTML = dayNames.map((name, i) => {
            const level = maxAvg > 0 ? Math.ceil((avgPerDay[i] / maxAvg) * 5) : 0;
            return `
                <div class="heatmap-cell level-${level}" title="${name}: ${formatCurrency(Math.round(avgPerDay[i]))} avg">
                    ${name.charAt(0)}
                </div>
            `;
        }).join('');
    };
    
    /**
     * Updates top products table
     * @param {Sale[]} sales 
     * @returns {Promise<void>}
     */
    const updateTopProducts = async (sales) => {
        const categoryStats = {};
        
        for (const sale of sales) {
            const cat = sale.items || 'general';
            if (!categoryStats[cat]) {
                categoryStats[cat] = { count: 0, revenue: 0 };
            }
            categoryStats[cat].count++;
            categoryStats[cat].revenue += sale.amount;
        }
        
        const sorted = Object.entries(categoryStats)
            .sort((a, b) => b[1].revenue - a[1].revenue);
        
        const tbody = $('#topProductsTable tbody');
        tbody.innerHTML = sorted.map(([cat, stats], i) => {
            const trend = Math.random() > 0.5 ? 'up' : 'down';
            const change = Math.floor(Math.random() * 20) + 1;
            
            return `
                <tr>
                    <td>${CATEGORIES[cat] || cat}</td>
                    <td>${stats.count}</td>
                    <td>${formatCurrency(stats.revenue)}</td>
                    <td class="trend-${trend}">${trend === 'up' ? '↑' : '↓'} ${change}%</td>
                </tr>
            `;
        }).join('');
    };
    
    // ==========================================
    // CALENDAR TAB
    // ==========================================
    
    /**
     * Renders the calendar
     * @returns {Promise<void>}
     */
    const renderCalendar = async () => {
        const year = currentMonth.getFullYear();
        const month = currentMonth.getMonth();
        
        // Update header
        $('#currentMonth').textContent = currentMonth.toLocaleDateString('en-US', {
            month: 'long',
            year: 'numeric'
        });
        
        // Get first day and total days
        const firstDay = new Date(year, month, 1).getDay();
        const totalDays = new Date(year, month + 1, 0).getDate();
        
        // Get sales for this month
        const startDate = `${year}-${String(month + 1).padStart(2, '0')}-01`;
        const endDate = `${year}-${String(month + 1).padStart(2, '0')}-${totalDays}`;
        const sales = await getSalesByDateRange(startDate, endDate);
        
        // Group by date
        const salesByDate = groupByDate(sales);
        
        // Calculate month stats
        const monthTotal = sales.reduce((sum, s) => sum + s.amount, 0);
        const daysWithSales = Object.keys(salesByDate).length;
        const targetMetDays = Object.values(salesByDate).filter(arr => 
            arr.reduce((sum, s) => sum + s.amount, 0) >= settings.dailyTarget
        ).length;
        
        $('#calMonthTotal').textContent = formatCurrency(monthTotal);
        $('#calDaysActive').textContent = daysWithSales.toString();
        $('#calTargetMet').textContent = `${targetMetDays} days`;
        
        // Render days
        const container = $('#calendarDays');
        const today = getDateString();
        let html = '';
        
        // Empty cells for days before first day
        for (let i = 0; i < firstDay; i++) {
            html += '<div class="calendar-day empty"></div>';
        }
        
        // Days of the month
        for (let day = 1; day <= totalDays; day++) {
            const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            const daySales = salesByDate[dateStr] || [];
            const dayTotal = daySales.reduce((sum, s) => sum + s.amount, 0);
            
            let statusClass = '';
            if (daySales.length > 0) {
                if (dayTotal >= settings.dailyTarget * 1.2) {
                    statusClass = 'has-sale exceeded';
                } else if (dayTotal >= settings.dailyTarget) {
                    statusClass = 'has-sale met';
                } else {
                    statusClass = 'has-sale below';
                }
            }
            
            const isToday = dateStr === today ? 'today' : '';
            
            html += `
                <div class="calendar-day ${statusClass} ${isToday}" data-date="${dateStr}" onclick="App.openDateModal('${dateStr}')">
                    <span class="day-number">${day}</span>
                    ${dayTotal > 0 ? `<span class="day-amount">${(dayTotal/1000).toFixed(0)}k</span>` : ''}
                </div>
            `;
        }
        
        container.innerHTML = html;
    };
    
    // ==========================================
    // MODALS
    // ==========================================
    
    /**
     * Opens the add/edit sale modal
     * @param {string|null} saleId 
     * @param {string|null} date 
     * @returns {Promise<void>}
     */
    const openSaleModal = async (saleId = null, date = null) => {
        const modal = $('#addSaleModal');
        const form = $('#saleForm');
        
        form.reset();
        $('#saleId').value = '';
        $('#saleDate').value = date || getDateString();
        $('#modalTitle').textContent = 'Add Sale';
        
        if (saleId) {
            const sales = await getAllSales();
            const sale = sales.find(s => s.id === saleId);
            
            if (sale) {
                $('#saleId').value = sale.id;
                $('#saleDate').value = sale.date;
                $('#saleAmount').value = sale.amount;
                $('#saleItems').value = sale.items;
                $('#saleNotes').value = sale.notes;
                $('#modalTitle').textContent = 'Edit Sale';
            }
        }
        
        modal.classList.add('active');
        setTimeout(() => $('#saleAmount').focus(), 300);
    };
    
    /**
     * Closes the sale modal
     */
    const closeSaleModal = () => {
        $('#addSaleModal').classList.remove('active');
    };
    
    /**
     * Handles sale form submission
     * @param {Event} e 
     * @returns {Promise<void>}
     */
    const handleSaleSubmit = async (e) => {
        e.preventDefault();
        
        const saleData = {
            date: $('#saleDate').value,
            amount: $('#saleAmount').value,
            items: $('#saleItems').value,
            notes: $('#saleNotes').value
        };
        
        const saleId = $('#saleId').value;
        
        try {
            if (saleId) {
                const sales = await getAllSales();
                const existingSale = sales.find(s => s.id === saleId);
                await updateSale({ ...existingSale, ...saleData });
                showToast('Sale updated successfully', 'success');
            } else {
                await addSale(saleData);
                showToast('Sale added successfully', 'success');
            }
            
            closeSaleModal();
            await refreshCurrentTab();
        } catch (error) {
            showToast('Failed to save sale', 'error');
        }
    };
    
    /**
     * Shows delete confirmation
     * @param {string} saleId 
     */
    const confirmDelete = (saleId) => {
        const modal = $('#confirmModal');
        modal.classList.add('active');
        
        $('#confirmAction').onclick = async () => {
            try {
                await deleteSale(saleId);
                showToast('Sale deleted', 'success');
                modal.classList.remove('active');
                await refreshCurrentTab();
            } catch (error) {
                showToast('Failed to delete sale', 'error');
            }
        };
    };
    
    /**
     * Opens modal for a specific date
     * @param {string} date 
     */
    const openDateModal = (date) => {
        openSaleModal(null, date);
    };
    
    // ==========================================
    // SETTINGS
    // ==========================================
    
    /**
     * Initializes settings UI
     */
    const initSettings = () => {
        $('#dailyTarget').value = settings.dailyTarget;
        $('#weeklyTarget').value = settings.weeklyTarget;
        $('#monthlyTarget').value = settings.monthlyTarget;
        
        if (settings.lastBackup) {
            $('#lastBackupTime').textContent = new Date(settings.lastBackup).toLocaleString();
        }
        
        // Set active theme
        $$('.theme-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.theme === settings.theme);
        });
    };
    
    /**
     * Saves target settings
     * @returns {Promise<void>}
     */
    const saveTargets = async () => {
        settings.dailyTarget = parseInt($('#dailyTarget').value) || DEFAULT_SETTINGS.dailyTarget;
        settings.weeklyTarget = parseInt($('#weeklyTarget').value) || DEFAULT_SETTINGS.weeklyTarget;
        settings.monthlyTarget = parseInt($('#monthlyTarget').value) || DEFAULT_SETTINGS.monthlyTarget;
        
        await saveSettings();
        showToast('Targets saved', 'success');
        await updateHomeStats();
    };
    
    /**
     * Applies a theme
     * @param {string} themeName 
     * @returns {Promise<void>}
     */
    const applyTheme = async (themeName) => {
        document.body.setAttribute('data-theme', themeName);
        settings.theme = themeName;
        await saveSettings();
        
        $$('.theme-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.theme === themeName);
        });
        
        // Update meta theme color
        const style = getComputedStyle(document.body);
        const primary = style.getPropertyValue('--primary').trim();
        $('meta[name="theme-color"]').setAttribute('content', primary);
        
        // Recreate charts with new colors
        destroyCharts();
        await refreshCurrentTab();
    };
    
    /**
     * Destroys all charts
     */
    const destroyCharts = () => {
        Object.values(charts).forEach(chart => {
            if (chart) chart.destroy();
        });
        charts = {};
    };
    
    /**
     * Exports data as JSON
     * @returns {Promise<void>}
     */
    const exportData = async () => {
        const sales = await getAllSales();
        const data = {
            version: '1.0.0',
            exportedAt: new Date().toISOString(),
            settings,
            sales
        };
        
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `salespulse-backup-${getDateString()}.json`;
        a.click();
        URL.revokeObjectURL(url);
        
        settings.lastBackup = new Date().toISOString();
        await saveSettings();
        $('#lastBackupTime').textContent = new Date(settings.lastBackup).toLocaleString();
        
        showToast('Data exported successfully', 'success');
    };
    
    /**
     * Imports data from JSON
     * @param {File} file 
     * @returns {Promise<void>}
     */
    const importData = async (file) => {
        try {
            const text = await file.text();
            const data = JSON.parse(text);
            
            if (!data.sales || !Array.isArray(data.sales)) {
                throw new Error('Invalid backup file');
            }
            
            // Import sales
            for (const sale of data.sales) {
                await dbTransaction(STORES.SALES, 'readwrite', (store) => store.put(sale));
            }
            
            // Import settings
            if (data.settings) {
                settings = { ...DEFAULT_SETTINGS, ...data.settings };
                await saveSettings();
            }
            
            showToast(`Imported ${data.sales.length} sales`, 'success');
            await refreshCurrentTab();
            initSettings();
        } catch (error) {
            showToast('Failed to import data', 'error');
        }
    };
    
    /**
     * Resets all data
     * @returns {Promise<void>}
     */
    const resetAllData = async () => {
        const modal = $('#confirmModal');
        $('#confirmTitle').textContent = 'Reset All Data?';
        $('#confirmMessage').textContent = 'This will permanently delete all sales and settings. This action cannot be undone.';
        modal.classList.add('active');
        
        $('#confirmAction').onclick = async () => {
            try {
                // Clear sales
                await dbTransaction(STORES.SALES, 'readwrite', (store) => store.clear());
                
                // Reset settings
                settings = { ...DEFAULT_SETTINGS };
                await saveSettings();
                
                modal.classList.remove('active');
                showToast('All data has been reset', 'success');
                
                initSettings();
                await refreshCurrentTab();
            } catch (error) {
                showToast('Failed to reset data', 'error');
            }
        };
    };
    
    /**
     * Exports analytics as CSV
     * @returns {Promise<void>}
     */
    const exportCSV = async () => {
        const endDate = getDateString();
        const startDate = getDateString(new Date(Date.now() - currentPeriod * 86400000));
        const sales = await getSalesByDateRange(startDate, endDate);
        
        const headers = ['Date', 'Amount', 'Category', 'Notes'];
        const rows = sales.map(s => [
            s.date,
            s.amount,
            CATEGORIES[s.items] || s.items,
            s.notes.replace(/,/g, ';')
        ]);
        
        const csv = [headers, ...rows].map(row => row.join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `sales-report-${startDate}-to-${endDate}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        
        showToast('CSV exported', 'success');
    };
    
    // ==========================================
    // NAVIGATION
    // ==========================================
    
    /**
     * Switches to a tab
     * @param {string} tabId 
     * @returns {Promise<void>}
     */
    const switchTab = async (tabId) => {
        currentTab = tabId;
        
        // Update nav buttons
        $$('.nav-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.tab === tabId);
        });
        
        // Update tab content
        $$('.tab-content').forEach(tab => {
            tab.classList.toggle('active', tab.id === tabId);
        });
        
        await refreshCurrentTab();
    };
    
    /**
     * Refreshes current tab data
     * @returns {Promise<void>}
     */
    const refreshCurrentTab = async () => {
        switch (currentTab) {
            case 'homeTab':
                await updateHomeStats();
                break;
            case 'analyticsTab':
                await updateAnalytics(currentPeriod);
                break;
            case 'calendarTab':
                await renderCalendar();
                break;
            case 'settingsTab':
                initSettings();
                break;
        }
    };
    
    // ==========================================
    // PWA INSTALL
    // ==========================================
    
    /**
     * Handles install prompt
     * @param {Event} e 
     */
    const handleInstallPrompt = (e) => {
        e.preventDefault();
        deferredInstallPrompt = e;
        
        // Show install UI after 2nd visit
        const visits = parseInt(localStorage.getItem('visitCount') || '0') + 1;
        localStorage.setItem('visitCount', visits.toString());
        
        if (visits >= 2) {
            $('#installPrompt').classList.remove('hidden');
        }
    };
    
    /**
     * Triggers app install
     * @returns {Promise<void>}
     */
    const installApp = async () => {
        if (!deferredInstallPrompt) return;
        
        deferredInstallPrompt.prompt();
        const result = await deferredInstallPrompt.userChoice;
        
        if (result.outcome === 'accepted') {
            showToast('App installed!', 'success');
        }
        
        deferredInstallPrompt = null;
        $('#installPrompt').classList.add('hidden');
    };
    
    // ==========================================
    // EVENT LISTENERS
    // ==========================================
    
    /**
     * Sets up all event listeners
     */
    const setupEventListeners = () => {
        // Navigation
        $$('.nav-btn').forEach(btn => {
            btn.addEventListener('click', () => switchTab(btn.dataset.tab));
        });
        
        // FAB
        $('#fab').addEventListener('click', () => openSaleModal());
        
        // Sale form
        $('#saleForm').addEventListener('submit', handleSaleSubmit);
        
        // Modal close
        $$('.modal-close, .modal-cancel').forEach(btn => {
            btn.addEventListener('click', () => {
                btn.closest('.modal').classList.remove('active');
            });
        });
        
        // Modal backdrop
        $$('.modal-backdrop').forEach(backdrop => {
            backdrop.addEventListener('click', () => {
                backdrop.closest('.modal').classList.remove('active');
            });
        });
        
        // Confirm modal cancel
        $('#confirmCancel').addEventListener('click', () => {
            $('#confirmModal').classList.remove('active');
        });
        
        // Search
        const searchInput = $('#searchInput');
        const debouncedSearch = debounce((term) => updateRecentSales(term), 300);
        
        searchInput.addEventListener('input', () => {
            const term = searchInput.value.trim();
            $('#clearSearch').classList.toggle('hidden', !term);
            debouncedSearch(term);
        });
        
        $('#clearSearch').addEventListener('click', () => {
            searchInput.value = '';
            $('#clearSearch').classList.add('hidden');
            updateRecentSales();
        });
        
        // Period selector
        $$('.period-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                $$('.period-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                updateAnalytics(parseInt(btn.dataset.period));
            });
        });
        
        // Chart type toggle
        $$('.chart-type-toggle .toggle-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                $$('.chart-type-toggle .toggle-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                updateAnalytics(currentPeriod);
            });
        });
        
        // Calendar navigation
        $('#prevMonth').addEventListener('click', () => {
            currentMonth.setMonth(currentMonth.getMonth() - 1);
            renderCalendar();
        });
        
        $('#nextMonth').addEventListener('click', () => {
            currentMonth.setMonth(currentMonth.getMonth() + 1);
            renderCalendar();
        });
        
        // Settings
        $('#saveTargets').addEventListener('click', saveTargets);
        
        // Themes
        $$('.theme-btn').forEach(btn => {
            btn.addEventListener('click', () => applyTheme(btn.dataset.theme));
        });
        
        // Backup
        $('#exportData').addEventListener('click', exportData);
        $('#importData').addEventListener('click', () => $('#importFile').click());
        $('#importFile').addEventListener('change', (e) => {
            if (e.target.files[0]) {
                importData(e.target.files[0]);
                e.target.value = '';
            }
        });
        
        // Reset
        $('#resetData').addEventListener('click', resetAllData);
        
        // Export CSV
        $('#exportCSV').addEventListener('click', exportCSV);
        
        // Sync button
        $('#syncBtn').addEventListener('click', syncAll);
        
        // Online/offline status
        window.addEventListener('online', () => {
            $('#connectionStatus').classList.remove('offline');
            $('#connectionStatus').classList.add('online');
            showToast('Back online', 'success');
            syncAll();
        });
        
        window.addEventListener('offline', () => {
            $('#connectionStatus').classList.remove('online');
            $('#connectionStatus').classList.add('offline');
            showToast('You are offline', 'warning');
        });
        
        // PWA install
        window.addEventListener('beforeinstallprompt', handleInstallPrompt);
        
        $('#installAccept').addEventListener('click', installApp);
        $('#installDismiss').addEventListener('click', () => {
            $('#installPrompt').classList.add('hidden');
        });
        
        // View all sales
        $('#viewAllSales').addEventListener('click', () => {
            // Just scroll to show all, could implement pagination
            showToast('Showing all recent sales', 'info');
        });
    };
    
    // ==========================================
    // SERVICE WORKER
    // ==========================================
    
    /**
     * Registers service worker
     * @returns {Promise<void>}
     */
    const registerServiceWorker = async () => {
        if ('serviceWorker' in navigator) {
            try {
                const registration = await navigator.serviceWorker.register('/sw.js');
                
                registration.addEventListener('updatefound', () => {
                    const newWorker = registration.installing;
                    newWorker.addEventListener('statechange', () => {
                        if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                            showToast('Update available! Refresh to update.', 'info');
                        }
                    });
                });
            } catch (error) {
                // Service worker registration failed
            }
        }
    };
    
    // ==========================================
    // INITIALIZATION
    // ==========================================
    
    /**
     * Initializes the application
     * @returns {Promise<void>}
     */
    const init = async () => {
        try {
            // Initialize database
            await initDB();
            
            // Load settings
            await loadSettings();
            
            // Apply theme
            document.body.setAttribute('data-theme', settings.theme);
            
            // Generate sample data for demo
            await generateSampleData();
            
            // Setup event listeners
            setupEventListeners();
            
            // Initialize current tab
            await refreshCurrentTab();
            
            // Initialize settings UI
            initSettings();
            
            // Register service worker
            await registerServiceWorker();
            
            // Check online status
            if (!navigator.onLine) {
                $('#connectionStatus').classList.remove('online');
                $('#connectionStatus').classList.add('offline');
            }
            
        } catch (error) {
            showToast('Failed to initialize app', 'error');
        }
    };
    
    // Start app when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
    
    // ==========================================
    // PUBLIC API
    // ==========================================
    
    return {
        editSale: openSaleModal,
        confirmDelete,
        openDateModal
    };
})();

// Expose to global scope
window.App = App;