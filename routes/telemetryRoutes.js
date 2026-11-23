const express = require('express');
const router = express.Router();
const { verifyToken, requireAdmin } = require('../middleware/authMiddleware');
const { addTelemetryData, syncISPUData, getTelemetryByStation } = require('../controllers/telemetryController');

router.post('/', verifyToken, requireAdmin, addTelemetryData);
router.post('/sync-ispu', verifyToken, requireAdmin, syncISPUData);
router.get('/:stationId', getTelemetryByStation);

module.exports = router;