"use client";

import { useEffect, useState } from "react";
import { API_URL } from "../lib/api";

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState<any[]>([]);

  useEffect(() => {
    const passenger = JSON.parse(localStorage.getItem("passenger") || "{}");

    if (!passenger?.id) return;

    fetch(`${API_URL}/notifications/${passenger.id}`, {
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${passenger.token || ""}`,
      },
    })
      .then((res) => {
        if (!res.ok) throw new Error("Unable to load notifications.");
        return res.json();
      })
      .then((data) => setNotifications(Array.isArray(data) ? data : []))
      .catch((error) => {
        console.error("NOTIFICATIONS ERROR:", error);
        setNotifications([]);
      });
  }, []);

  return (
    <div className="max-w-2xl mx-auto p-4">
      <h1 className="text-2xl font-bold mb-4">Notifications</h1>

      {notifications.length === 0 ? (
        <p>No notifications yet.</p>
      ) : (
        notifications.map((notification) => (
          <div
            key={notification.id}
            className="bg-white border rounded-lg p-4 mb-3 shadow"
          >
            <h3 className="font-semibold">{notification.title}</h3>

            <p>{notification.message}</p>

            <p className="text-xs text-gray-500 mt-2">
              {new Date(notification.created_at).toLocaleString()}
            </p>
          </div>
        ))
      )}
    </div>
  );
}
