require('dotenv').config();
console.log("Loaded MONGO:", process.env.MONGO_URI);

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');


const app = express();

// Middleware
app.use(helmet());
app.use(cors());
app.use(express.json());

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
});
app.use('/api/', limiter);

// MongoDB Connection
mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log("MongoDB connected"))
  .catch(err => console.error("MongoDB error:", err));

// ==================== SCHEMAS ====================

// User Schema
const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  name: { type: String, required: true },
  phone: String,
  preferredLanguage: { type: String, default: 'en' },
  createdAt: { type: Date, default: Date.now },
});

// Expense Schema
const expenseSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  amount: { type: Number, required: true },
  category: {
    type: String,
    enum: [
      'food',
      'education',
      'travel',
      'entertainment',
      'utilities',
      'healthcare',
      'other',
    ],
    required: true,
  },
  description: String,
  date: { type: Date, default: Date.now },
  paymentMethod: {
    type: String,
    enum: ['cash', 'upi', 'card', 'wallet'],
    default: 'cash',
  },
  isRecurring: { type: Boolean, default: false },
});

// Income Schema
const incomeSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  amount: { type: Number, required: true },
  source: {
    type: String,
    enum: ['salary', 'scholarship', 'freelance', 'parttime', 'other'],
    required: true,
  },
  description: String,
  date: { type: Date, default: Date.now },
});

// Budget Schema
const budgetSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  category: { type: String, required: true },
  monthlyLimit: { type: Number, required: true },
  currentSpend: { type: Number, default: 0 },
  month: { type: String, required: true }, // YYYY-MM
  alerts: [
    {
      threshold: Number,
      triggered: { type: Boolean, default: false },
    },
  ],
});

// Fraud Alert Schema
const fraudAlertSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  alertType: {
    type: String,
    enum: ['unusual_amount', 'unusual_frequency'],
    required: true,
  },
  severity: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
  description: String,
  acknowledged: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
});

const User = mongoose.model('User', userSchema);
const Expense = mongoose.model('Expense', expenseSchema);
const Income = mongoose.model('Income', incomeSchema);
const Budget = mongoose.model('Budget', budgetSchema);
const FraudAlert = mongoose.model('FraudAlert', fraudAlertSchema);

// ==================== AUTH MIDDLEWARE ====================

const authenticateToken = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Access token required' });

  jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key', (err, user) => {
    if (err) return res.status(403).json({ error: 'Invalid token' });
    req.user = user;
    next();
  });
};

// ==================== AUTH ROUTES ====================

// Register
app.post('/api/auth/register', async (req, res) => {
  try {
    const { email, password, name, phone, preferredLanguage } = req.body;

    if (await User.findOne({ email })) {
      return res.status(400).json({ error: 'User already exists' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = new User({
      email,
      password: hashedPassword,
      name,
      phone,
      preferredLanguage,
    });

    await user.save();

    const token = jwt.sign(
      { userId: user._id, email: user.email },
      process.env.JWT_SECRET || 'your-secret-key',
      { expiresIn: '7d' }
    );

    res.status(201).json({
      message: 'User registered successfully',
      token,
      user: {
        id: user._id,
        email: user.email,
        name: user.name,
      },
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Login
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    const user = await User.findOne({ email });
    if (!user || !await bcrypt.compare(password, user.password)) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = jwt.sign(
      { userId: user._id, email: user.email },
      process.env.JWT_SECRET || 'your-secret-key',
      { expiresIn: '7d' }
    );

    res.json({
      message: 'Login successful',
      token,
      user: {
        id: user._id,
        email: user.email,
        name: user.name,
      },
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==================== EXPENSE ROUTES ====================

// Add Expense
app.post('/api/expenses', authenticateToken, async (req, res) => {
  try {
    const { amount, category, description, paymentMethod, isRecurring } = req.body;

    const expense = new Expense({
      userId: req.user.userId,
      amount,
      category,
      description,
      paymentMethod,
      isRecurring,
    });

    await expense.save();

    // Update monthly budget usage
    const currentMonth = new Date().toISOString().slice(0, 7);
    await Budget.findOneAndUpdate(
      { userId: req.user.userId, category, month: currentMonth },
      { $inc: { currentSpend: amount } }
    );

    // Fraud detection
    await checkForFraud(req.user.userId, expense);

    res.status(201).json({ message: 'Expense added successfully', expense });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get Expenses
app.get('/api/expenses', authenticateToken, async (req, res) => {
  try {
    const expenses = await Expense.find({ userId: req.user.userId }).sort({ date: -1 });
    res.json({ expenses });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Expense Stats
app.get('/api/expenses/stats', authenticateToken, async (req, res) => {
  try {
    const expenses = await Expense.find({ userId: req.user.userId });

    const categoryTotals = {};
    let total = 0;

    expenses.forEach((e) => {
      total += e.amount;
      categoryTotals[e.category] = (categoryTotals[e.category] || 0) + e.amount;
    });

    res.json({
      totalExpenses: total,
      categoryBreakdown: categoryTotals,
      count: expenses.length,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==================== INCOME ROUTES ====================

app.post('/api/income', authenticateToken, async (req, res) => {
  try {
    const { amount, source, description } = req.body;

    const income = new Income({
      userId: req.user.userId,
      amount,
      source,
      description,
    });

    await income.save();

    res.status(201).json({ message: 'Income added successfully', income });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/income', authenticateToken, async (req, res) => {
  try {
    const income = await Income.find({ userId: req.user.userId }).sort({ date: -1 });
    const total = income.reduce((acc, i) => acc + i.amount, 0);

    res.json({ income, totalIncome: total });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==================== BUDGET ROUTES ====================

app.post('/api/budget', authenticateToken, async (req, res) => {
  try {
    const { category, monthlyLimit, alertThresholds } = req.body;

    const month = new Date().toISOString().slice(0, 7);

    const alerts = alertThresholds
      ? alertThresholds.map((t) => ({ threshold: t }))
      : [{ threshold: 50 }, { threshold: 80 }, { threshold: 100 }];

    const budget = await Budget.findOneAndUpdate(
      { userId: req.user.userId, category, month },
      { monthlyLimit, alerts, currentSpend: 0 },
      { upsert: true, new: true }
    );

    res.json({ message: 'Budget set successfully', budget });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/budget', authenticateToken, async (req, res) => {
  try {
    const month = new Date().toISOString().slice(0, 7);
    const budgets = await Budget.find({ userId: req.user.userId, month });

    res.json({ budgets });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Recommendations (AI-like logic)
app.get('/api/budget/recommendations', authenticateToken, async (req, res) => {
  try {
    const expenses = await Expense.find({ userId: req.user.userId });
    const income = await Income.find({ userId: req.user.userId });

    const totalIncome = income.reduce((sum, inc) => sum + inc.amount, 0);
    const totalExpenses = expenses.reduce((sum, inc) => sum + inc.amount, 0);

    const recommendations = [];

    if (totalIncome > 0 && totalExpenses > totalIncome * 0.8) {
      recommendations.push({
        suggestion: 'Your expenses exceed 80% of your income. Consider cutting discretionary spending.',
      });
    }

    res.json({ recommendations });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==================== FRAUD ROUTES ====================

app.get('/api/fraud/alerts', authenticateToken, async (req, res) => {
  try {
    const alerts = await FraudAlert.find({
      userId: req.user.userId,
      acknowledged: false,
    }).sort({ createdAt: -1 });

    res.json({ alerts });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/fraud/alerts/:id/acknowledge', authenticateToken, async (req, res) => {
  try {
    const alert = await FraudAlert.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.userId },
      { acknowledged: true },
      { new: true }
    );

    res.json({ message: 'Alert acknowledged', alert });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==================== FINANCIAL LITERACY ====================

app.get('/api/literacy/tips', authenticateToken, (req, res) => {
  const tips = [
    {
      category: 'savings',
      title: 'Emergency Fund',
      content: 'Save at least 3–6 months of expenses in an emergency fund.',
    },
    {
      category: 'investment',
      title: 'Start SIP Early',
      content: 'Invest in mutual funds through SIP to grow your wealth gradually.',
    },
    {
      category: 'budgeting',
      title: '50-30-20 Rule',
      content: '50% needs, 30% wants, 20% savings.',
    },
  ];

  res.json({ tips });
});

// ==================== FRAUD CHECK LOGIC ====================

async function checkForFraud(userId, expense) {
  try {
    const last24hrs = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const recentExpenses = await Expense.find({
      userId,
      date: { $gte: last24hrs },
    });

    const avgExpense = await Expense.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(userId) } },
      { $group: { _id: null, avg: { $avg: '$amount' } } },
    ]);

    const userAvg = avgExpense[0]?.avg || 0;

    if (expense.amount > userAvg * 3 && userAvg > 0) {
      await new FraudAlert({
        userId,
        alertType: 'unusual_amount',
        severity: 'high',
        description: `Expense ₹${expense.amount} is unusually high compared to your average ₹${userAvg.toFixed(
          2
        )}`,
      }).save();
    }

    if (recentExpenses.length > 10) {
      await new FraudAlert({
        userId,
        alertType: 'unusual_frequency',
        severity: 'medium',
        description: `You made ${recentExpenses.length} expenses in the last 24 hours.`,
      }).save();
    }
  } catch (err) {
    console.error('Fraud check failed:', err);
  }
}

// ==================== START SERVER ====================
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`SecureFin backend running on port ${PORT}`);
});
