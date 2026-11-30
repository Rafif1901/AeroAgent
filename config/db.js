const mongoose = require('mongoose');

let cachedPromise = null;

const connectDB = async () => {
    if (mongoose.connection.readyState === 1) {
        return mongoose.connection;
    }

    if (!cachedPromise) {
        const mongoUri = process.env.MONGO_URI || process.env.MONGODB_URI;
        if (!mongoUri) {
            throw new Error('MONGO_URI belum diatur di Environment Variables.');
        }

        cachedPromise = mongoose
            .connect(mongoUri, {
                serverSelectionTimeoutMS: 10000
            })
            .then((conn) => {
                console.log('Successfully connected to MongoDB Atlas');
                return conn;
            })
            .catch((error) => {
                cachedPromise = null;
                console.error('Failed to connect to MongoDB Atlas:', error.message);
                throw error;
            });
    }

    return cachedPromise;
};

module.exports = connectDB;