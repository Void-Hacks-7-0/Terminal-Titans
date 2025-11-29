const API_URL = 'http://localhost:5000/api'; // Ensure this matches your backend port

// --- Auth Helper ---
function getToken() {
    return localStorage.getItem('token');
}

function getAuthHeaders() {
    return {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${getToken()}`
    };
}

function logout() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.href = 'login.html';
}

// --- Event Listeners ---

// 1. Register
const registerForm = document.getElementById('registerForm');
if (registerForm) {
    registerForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = {
            name: document.getElementById('regName').value,
            email: document.getElementById('regEmail').value,
            password: document.getElementById('regPassword').value,
            phone: document.getElementById('regPhone').value
        };

        try {
            const res = await fetch(`${API_URL}/auth/register`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (res.ok) {
                alert('Registration Successful! Please Login.');
                window.location.href = 'login.html';
            } else {
                alert(data.error);
            }
        } catch (err) { alert('Error connecting to server'); }
    });
}

// 2. Login
const loginForm = document.getElementById('loginForm');
if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = {
            email: document.getElementById('loginEmail').value,
            password: document.getElementById('loginPassword').value
        };

        try {
            const res = await fetch(`${API_URL}/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (res.ok) {
                localStorage.setItem('token', data.token);
                localStorage.setItem('user', JSON.stringify(data.user));
                window.location.href = 'dashboard.html';
            } else {
                alert(data.error);
            }
        } catch (err) { alert('Error connecting to server'); }
    });
}

// --- Dashboard Logic ---

// Toggle UI for Expense/Income
let currentTransType = 'expense';
function toggleTransType(type) {
    currentTransType = type;
    if (type === 'expense') {
        document.getElementById('expenseFields').style.display = 'block';
        document.getElementById('incomeFields').style.display = 'none';
        document.getElementById('btnExp').classList.add('btn-secondary');
        document.getElementById('btnInc').classList.remove('btn-secondary');
    } else {
        document.getElementById('expenseFields').style.display = 'none';
        document.getElementById('incomeFields').style.display = 'block';
        document.getElementById('btnInc').classList.add('btn-secondary');
        document.getElementById('btnExp').classList.remove('btn-secondary');
    }
}

async function loadDashboardData() {
    const user = JSON.parse(localStorage.getItem('user'));
    if (!user) window.location.href = 'login.html';
    document.getElementById('welcomeMsg').innerText = `Welcome, ${user.name}!`;

    fetchStats();
    fetchFraudAlerts();
    fetchLiteracyTips();
    fetchBudgets();
}

// Add Transaction
const transactionForm = document.getElementById('transactionForm');
if (transactionForm) {
    transactionForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const amount = document.getElementById('transAmount').value;
        const description = document.getElementById('transDesc').value;

        let url, body;
        
        if (currentTransType === 'expense') {
            url = `${API_URL}/expenses`;
            body = {
                amount, description,
                category: document.getElementById('transCategory').value,
                paymentMethod: document.getElementById('transPayment').value
            };
        } else {
            url = `${API_URL}/income`;
            body = {
                amount, description,
                source: document.getElementById('incSource').value
            };
        }

        try {
            const res = await fetch(url, {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify(body)
            });
            if(res.ok) {
                alert(`${currentTransType} Added!`);
                transactionForm.reset();
                fetchStats(); // Refresh stats
                if(currentTransType === 'expense') fetchFraudAlerts(); // Check fraud
                fetchBudgets();
            } else {
                const data = await res.json();
                alert(data.error);
            }
        } catch (err) { console.error(err); }
    });
}

// Fetch Stats
async function fetchStats() {
    try {
        const [expRes, incRes] = await Promise.all([
            fetch(`${API_URL}/expenses/stats`, { headers: getAuthHeaders() }),
            fetch(`${API_URL}/income`, { headers: getAuthHeaders() })
        ]);

        const expData = await expRes.json();
        const incData = await incRes.json();

        const totalExp = expData.totalExpenses || 0;
        const totalInc = incData.totalIncome || 0;

        document.getElementById('statExpense').innerText = `-₹${totalExp}`;
        document.getElementById('statIncome').innerText = `+₹${totalInc}`;
        document.getElementById('totalBalance').innerText = `₹${totalInc - totalExp}`;
    } catch (err) { console.error(err); }
}

// Fetch Fraud Alerts
async function fetchFraudAlerts() {
    try {
        const res = await fetch(`${API_URL}/fraud/alerts`, { headers: getAuthHeaders() });
        const data = await res.json();
        const container = document.getElementById('fraudAlertsContainer');
        
        if (data.alerts && data.alerts.length > 0) {
            container.innerHTML = '';
            data.alerts.forEach(alert => {
                const div = document.createElement('div');
                div.className = 'fraud-alert';
                div.innerHTML = `
                    <strong>${alert.alertType.replace('_', ' ').toUpperCase()}</strong>
                    <p>${alert.description}</p>
                    <button class="btn-danger" style="padding: 5px;" onclick="ackAlert('${alert._id}')">Acknowledge</button>
                `;
                container.appendChild(div);
            });
        }
    } catch (err) { console.error(err); }
}

async function ackAlert(id) {
    await fetch(`${API_URL}/fraud/alerts/${id}/acknowledge`, { 
        method: 'PUT',
        headers: getAuthHeaders() 
    });
    fetchFraudAlerts();
}

// Fetch Tips
async function fetchLiteracyTips() {
    try {
        const res = await fetch(`${API_URL}/literacy/tips`, { headers: getAuthHeaders() });
        const data = await res.json();
        if(data.tips && data.tips.length > 0) {
            // Pick a random tip
            const tip = data.tips[Math.floor(Math.random() * data.tips.length)];
            document.getElementById('literacyTip').innerHTML = `
                <strong>${tip.title}</strong><br>${tip.content}
            `;
        }
    } catch (err) { console.error(err); }
}

// Budget Logic
const budgetForm = document.getElementById('budgetForm');
if(budgetForm) {
    budgetForm.addEventListener('submit', async(e) => {
        e.preventDefault();
        const category = document.getElementById('budgetCategory').value;
        const limit = document.getElementById('budgetLimit').value;

        await fetch(`${API_URL}/budget`, {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify({ category, monthlyLimit: limit })
        });
        alert('Budget Set!');
        fetchBudgets();
    });
}

async function fetchBudgets() {
    try {
        const res = await fetch(`${API_URL}/budget`, { headers: getAuthHeaders() });
        const data = await res.json();
        const container = document.getElementById('budgetDisplay');
        container.innerHTML = '';

        if(data.budgets) {
            data.budgets.forEach(b => {
                const percent = Math.min((b.currentSpend / b.monthlyLimit) * 100, 100);
                const color = percent > 90 ? '#d63031' : '#00b894';
                
                const div = document.createElement('div');
                div.style.marginBottom = '10px';
                div.innerHTML = `
                    <div style="display:flex; justify-content:space-between;">
                        <strong>${b.category.toUpperCase()}</strong>
                        <small>₹${b.currentSpend} / ₹${b.monthlyLimit}</small>
                    </div>
                    <div style="height: 10px; background: #eee; border-radius: 5px; overflow: hidden; margin-top: 5px;">
                        <div style="width: ${percent}%; background: ${color}; height: 100%; transition: width 0.5s;"></div>
                    </div>
                `;
                container.appendChild(div);
            });
        }
    } catch (err) { console.error(err); }
}