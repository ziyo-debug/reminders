import mongoose from 'mongoose';

/**
 * Connect to MongoDB using Mongoose.
 * Ensures a valid connection string is provided and logs connection lifecycle events.
 */
export async function connectDB() {
  const mongoUri = process.env.MONGODB_URI;

  if (!mongoUri || mongoUri.includes('your_mongodb')) {
    throw new Error(
      'MONGODB_URI is missing or still uses a placeholder. Please set a valid MongoDB connection string in .env'
    );
  }

  mongoose.set('strictQuery', true);

  mongoose.connection.on('connected', () => {
    console.log('✅ MongoDB connected successfully');
  });

  mongoose.connection.on('error', (err) => {
    console.error('❌ MongoDB connection error:', err.message);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('⚠️ MongoDB disconnected');
  });

  await mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 10000,
  });

  return mongoose.connection;
}

/**
 * Gracefully close the MongoDB connection on server shutdown.
 */
export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close();
    console.log('🔌 MongoDB connection closed');
  }
}
