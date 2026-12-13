import mongoose from 'mongoose';
import { env } from './env.js';

// Connects to MongoDB and, on failure, prints actionable setup hints.
// The connection string itself (which contains the password) is never printed.
export async function connectMongo(): Promise<void> {
  try {
    await mongoose.connect(env.MONGODB_URI);
  } catch (err) {
    const uri = env.MONGODB_URI;
    console.error('MongoDB connection failed. Check these, in order:');
    if (uri.includes('<password>') || uri.includes('<db_password>')) {
      console.error('  1. MONGODB_URI still contains a <password> placeholder. Replace it with the real Atlas database password in apps/api/.env and save.');
    } else if (uri.startsWith('mongodb://127.0.0.1') || uri.startsWith('mongodb://localhost')) {
      console.error('  1. MONGODB_URI points to a local MongoDB. Start your local MongoDB, or paste your MongoDB Atlas mongodb+srv://.../teamflow?... URI into apps/api/.env and save.');
    } else if (uri.startsWith('mongodb+srv://')) {
      console.error('  1. Atlas cluster is running (not paused).');
      console.error('  2. Atlas Network Access allows your current IP (Add Current IP Address).');
      console.error('  3. Atlas Database Access username/password in the URI are correct (URL-encode special characters, or use a letters/numbers password).');
      console.error('  4. The URI includes the database name: ...mongodb.net/teamflow?retryWrites=true&w=majority');
    }
    console.error('  Also confirm apps/api/.env is saved and commands run from the repo root (the folder containing the root package.json).');
    throw err;
  }
}
