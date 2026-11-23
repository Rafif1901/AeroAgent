const mongoose = require('mongoose');

const telemetrySchema = new mongoose.Schema({
    stationId: { type: String, required: true, index: true },
    locationName: { type: String, default: 'Jakarta' },
    region: { type: String, default: 'DKI Jakarta' },
    latitude: { type: Number, required: true, default: -6.1944 },
    longitude: { type: Number, required: true, default: 106.8229 },
    bucketDate: { type: Date, required: true, index: true },
    count: { type: Number, default: 0 },
    readings: [{
        timestamp: { type: Date, required: true },
        pm25: { type: Number, required: true },
        pm10: { type: Number, default: 0 },
        co: { type: Number, default: 0 },
        so2: { type: Number, default: 0 },
        no2: { type: Number, default: 0 },
        o3: { type: Number, default: 0 },
        ispuMax: { type: Number, default: 50 },
        criticalPollutant: { type: String, default: 'PM25' },
        categori: { type: String, default: 'SEDANG' },
        temperature: { type: Number, default: 29.0 },
        humidity: { type: Number, default: 75.0 },
        windSpeed: { type: Number, default: 2.2 },
        externalEvent: { type: String, default: 'Normal' }
    }]
});

module.exports = mongoose.model('Telemetry', telemetrySchema);