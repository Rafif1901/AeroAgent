const express = require('express');
const router = express.Router();
const { verifyToken, requireAdmin } = require('../middleware/authMiddleware');
const { analyzeAndEscalate, getDashboardOverview, approveTaskDispatch } = require('../controllers/dashboardController');

router.get('/overview', getDashboardOverview);
router.post('/analyze', verifyToken, requireAdmin, analyzeAndEscalate);
router.patch('/warnings/:id/approve', verifyToken, requireAdmin, approveTaskDispatch);

module.exports = router;