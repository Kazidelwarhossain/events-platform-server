import express from "express";
import cors from "cors";
import { ObjectId } from "mongodb";
import { connectToMongoDB } from "./db.js";

const app = express();
const port = process.env.PORT || 8000;

app.use(cors());
app.use(express.json());

const db = await connectToMongoDB();
const events = db.collection("events");
const joined = db.collection("joinedEvents");

const today = () => new Date().toISOString().split("T")[0];

app.get("/", (req, res) => res.send("Server is running"));

// নতুন ইভেন্ট তৈরি
app.post("/events", async (req, res) => {
  const { title, description, eventType, thumbnail, location, eventDate, creatorEmail } = req.body;

  if (!title || !description || !eventType || !thumbnail || !location || !eventDate || !creatorEmail) {
    return res.status(400).send({ message: "All fields are required" });
  }
  if (eventDate < today()) {
    return res.status(400).send({ message: "Date must be in the future" });
  }

  const result = await events.insertOne({
    title, description, eventType, thumbnail, location, eventDate,
    creatorEmail, createdAt: new Date(),
  });
  res.send(result);
});

// upcoming ইভেন্ট (?limit=6 দিলে সীমা)
app.get("/events", async (req, res) => {
  const limit = parseInt(req.query.limit) || 0;
  const result = await events
    .find({ eventDate: { $gte: today() } })
    .sort({ eventDate: 1 })
    .limit(limit)
    .toArray();
  res.send(result);
});

// একটি ইভেন্ট
app.get("/events/:id", async (req, res) => {
  if (!ObjectId.isValid(req.params.id)) {
    return res.status(400).send({ message: "Invalid id" });
  }
  const event = await events.findOne({ _id: new ObjectId(req.params.id) });
  if (!event) return res.status(404).send({ message: "Event not found" });
  res.send(event);
});

// Join
app.post("/join", async (req, res) => {
  const { eventId, userEmail } = req.body;
  if (!ObjectId.isValid(eventId) || !userEmail) {
    return res.status(400).send({ message: "Invalid data" });
  }

  const event = await events.findOne({ _id: new ObjectId(eventId) });
  if (!event) return res.status(404).send({ message: "Event not found" });

  const already = await joined.findOne({ eventId, userEmail });
  if (already) return res.status(409).send({ message: "Already joined" });

  const result = await joined.insertOne({
    eventId, userEmail, joinedAt: new Date(),
    title: event.title, location: event.location,
    eventDate: event.eventDate, thumbnail: event.thumbnail,
    eventType: event.eventType,
  });
  res.send(result);
});

// আমার joined ইভেন্ট (তারিখ অনুযায়ী)
app.get("/joined-events", async (req, res) => {
  const result = await joined
    .find({ userEmail: req.query.email })
    .sort({ eventDate: 1 })
    .toArray();
  res.send(result);
});

// আমার তৈরি ইভেন্ট
app.get("/my-events", async (req, res) => {
  const result = await events
    .find({ creatorEmail: req.query.email })
    .sort({ eventDate: 1 })
    .toArray();
  res.send(result);
});

// আপডেট (শুধু মালিক)
app.put("/events/:id", async (req, res) => {
  const { email, ...data } = req.body;
  const event = await events.findOne({ _id: new ObjectId(req.params.id) });
  if (!event) return res.status(404).send({ message: "Event not found" });
  if (event.creatorEmail !== email) {
    return res.status(403).send({ message: "Forbidden" });
  }
  if (data.eventDate && data.eventDate < today()) {
    return res.status(400).send({ message: "Date must be in the future" });
  }

  const { title, description, eventType, thumbnail, location, eventDate } = data;
  const result = await events.updateOne(
    { _id: event._id },
    { $set: { title, description, eventType, thumbnail, location, eventDate } }
  );
  res.send(result);
});

// ডিলিট (শুধু মালিক)
app.delete("/events/:id", async (req, res) => {
  const event = await events.findOne({ _id: new ObjectId(req.params.id) });
  if (!event) return res.status(404).send({ message: "Event not found" });
  if (event.creatorEmail !== req.query.email) {
    return res.status(403).send({ message: "Forbidden" });
  }
  const result = await events.deleteOne({ _id: event._id });
  res.send(result);
});

if (process.env.NODE_ENV !== "production") {
  app.listen(port, () => console.log(`Server on port ${port}`));
}

export default app;