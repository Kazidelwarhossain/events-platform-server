import "dotenv/config";
import express from "express";
import cors from "cors";
import { ObjectId } from "mongodb";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { connectToMongoDB } from "./db.js";

const app = express();
const port = process.env.PORT || 8000;

app.use(cors());
app.use(express.json());

const db = await connectToMongoDB();
const events = db.collection("events");
const joined = db.collection("joinedEvents");

const today = () => new Date().toISOString().split("T")[0];

// ---- JWT যাচাই ----
const JWKS = createRemoteJWKSet(new URL(`${process.env.AUTH_URL}/api/auth/jwks`));

const verifyToken = async (req, res, next) => {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) return res.status(401).send({ message: "Unauthorized" });

  try {
    const { payload } = await jwtVerify(token, JWKS);
    if (!payload.email) return res.status(401).send({ message: "Unauthorized" });
    req.user = { email: payload.email, name: payload.name };
    next();
  } catch {
    res.status(401).send({ message: "Invalid or expired token" });
  }
};

app.get("/", (req, res) => res.send("Server is running"));

// নতুন ইভেন্ট 🔒
app.post("/events", verifyToken, async (req, res) => {
  const { title, description, eventType, thumbnail, location, eventDate } = req.body;

  if (!title || !description || !eventType || !thumbnail || !location || !eventDate) {
    return res.status(400).send({ message: "All fields are required" });
  }
  if (eventDate < today()) {
    return res.status(400).send({ message: "Date must be in the future" });
  }

  const result = await events.insertOne({
    title, description, eventType, thumbnail, location, eventDate,
    creatorEmail: req.user.email,
    createdAt: new Date(),
  });
  res.send(result);
});

// upcoming ইভেন্ট (পাবলিক)
app.get("/events", async (req, res) => {
  const limit = parseInt(req.query.limit) || 0;
  const result = await events
    .find({ eventDate: { $gte: today() } })
    .sort({ eventDate: 1 })
    .limit(limit)
    .toArray();
  res.send(result);
});

// একটি ইভেন্ট (পাবলিক)
app.get("/events/:id", async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) {
    return res.status(400).send({ message: "Invalid id" });
  }
  const event = await events.findOne({ _id: new ObjectId(req.params.id) });
  if (!event) return res.status(404).send({ message: "Event not found" });
  res.send(event);
});

// Join 🔒
app.post("/join", verifyToken, async (req, res) => {
  const { eventId } = req.body;
  const userEmail = req.user.email;

  if (!ObjectId.isValid(eventId)) {
    return res.status(400).send({ message: "Invalid data" });
  }

  const event = await events.findOne({ _id: new ObjectId(eventId) });
  if (!event) return res.status(404).send({ message: "Event not found" });

  const already = await joined.findOne({ eventId, userEmail });
  if (already) return res.status(409).send({ message: "Already joined" });

  const result = await joined.insertOne({
    eventId, userEmail, userName: req.user.name, joinedAt: new Date(),
    title: event.title, location: event.location,
    eventDate: event.eventDate, thumbnail: event.thumbnail,
    eventType: event.eventType,
  });
  res.send(result);
});

// আমার joined ইভেন্ট 🔒
app.get("/joined-events", verifyToken, async (req, res) => {
  const result = await joined
    .find({ userEmail: req.user.email })
    .sort({ eventDate: 1 })
    .toArray();
  res.send(result);
});

// আমার তৈরি ইভেন্ট 🔒
app.get("/my-events", verifyToken, async (req, res) => {
  const result = await events
    .find({ creatorEmail: req.user.email })
    .sort({ eventDate: 1 })
    .toArray();
  res.send(result);
});

// আপডেট 🔒 (শুধু মালিক)
app.put("/events/:id", verifyToken, async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) {
    return res.status(400).send({ message: "Invalid id" });
  }
  const event = await events.findOne({ _id: new ObjectId(req.params.id) });
  if (!event) return res.status(404).send({ message: "Event not found" });
  if (event.creatorEmail !== req.user.email) {
    return res.status(403).send({ message: "Forbidden" });
  }

  const { title, description, eventType, thumbnail, location, eventDate } = req.body;
  if (eventDate && eventDate < today()) {
    return res.status(400).send({ message: "Date must be in the future" });
  }

  const result = await events.updateOne(
    { _id: event._id },
    { $set: { title, description, eventType, thumbnail, location, eventDate } }
  );
  res.send(result);
});

// ডিলিট 🔒 (শুধু মালিক)
app.delete("/events/:id", verifyToken, async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) {
    return res.status(400).send({ message: "Invalid id" });
  }
  const event = await events.findOne({ _id: new ObjectId(req.params.id) });
  if (!event) return res.status(404).send({ message: "Event not found" });
  if (event.creatorEmail !== req.user.email) {
    return res.status(403).send({ message: "Forbidden" });
  }
  const result = await events.deleteOne({ _id: event._id });
  res.send(result);
});

if (process.env.NODE_ENV !== "production") {
  app.listen(port, () => console.log(`Server on port ${port}`));
}

export default app;