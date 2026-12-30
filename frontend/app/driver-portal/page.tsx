"use client";

import { useEffect, useRef, useState } from "react";

import AuthGuard from "../components/AuthGuard";
import { DriverRegionalOffers } from "../components/RegionalFareOffers";
import RouteXCapacityLabel from "../components/RouteXCapacityLabel";
import LogoutButton from "../components/LogoutButton";
import { showNotification } from "../lib/notifications";
import { API_URL } from "../lib/api";
import DriverMembershipPanel from "./DriverMembershipPanel";
import MonthlyTransportPanel from "./MonthlyTransportPanel";
import TownConnectDriver from "./TownConnectDriver";
import RouteXChat from "../components/RouteXChat";
import { isValidSessionToken } from "../lib/session";


function distanceToPickupMetres(
  driverLat: number,
  driverLng: number,
  pickupLat: number,
  pickupLng: number,
): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const earthRadius = 6371000;

  const latDifference = radians(pickupLat - driverLat);
  const lngDifference = radians(pickupLng - driverLng);

  const a =
    Math.sin(latDifference / 2) ** 2 +
    Math.cos(radians(driverLat)) *
    Math.cos(radians(pickupLat)) *
    Math.sin(lngDifference / 2) ** 2;

  return earthRadius * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
}

export default function DriverPortalPage() {
  const [status, setStatus] = useState<"available" | "offline">("available");
  const [driver, setDriver] = useState<any>(null);
  const [driverLocation, setDriverLocation] = useState<{
    lat: number;
    lng: number;
    updatedAt: number;
  } | null>(null);
  const [availableDeliveries, setAvailableDeliveries] = useState<any[]>([]);
  const [myDeliveries, setMyDeliveries] = useState<any[]>([]);
  const [deliveryBusyId, setDeliveryBusyId] = useState<number | null>(null);
  const [deliveryPins, setDeliveryPins] = useState<Record<number, string>>({});
  const [deliveryLoading, setDeliveryLoading] = useState(true);
  const [scheduledRides, setScheduledRides] = useState<any[]>([]);
  const scheduledAlertTracker = useRef<Map<string, string> | null>(null);
  const deliveryAlertTracker = useRef<Set<string> | null>(null);
  const ridesRefreshInProgress = useRef(false);
  const [liveRequests, setLiveRequests] = useState<any[]>([]);
  const [acceptedTrips, setAcceptedTrips] = useState<any[]>([]);
  const [inProgressTrips, setInProgressTrips] = useState<any[]>([]);
  const [completedTrips, setCompletedTrips] = useState<any[]>([]);
  const [earningsMonths, setEarningsMonths] = useState<Array<{
    month: string; trips: number; gross_fares: string;
    passenger_portion: string; promo_portion: string;
  }>>([]);
  const [earningsLoading, setEarningsLoading] = useState(true);
  const [earningsError, setEarningsError] = useState(false);
  const [showEarningsHistory, setShowEarningsHistory] = useState(false);
  const [completingId, setCompletingId] = useState<number | null>(null);
  const [stopBusyId, setStopBusyId] = useState<number | null>(null);
  const stopProgressLock = useRef(false);
  const [showRecentTrips, setShowRecentTrips] = useState(false);
  const [showMembershipPage, setShowMembershipPage] = useState(false);
  const [showTownConnect, setShowTownConnect] = useState(false);
  const [townConnectPreview, setTownConnectPreview] = useState(false);
  const [townConnectEnabled, setTownConnectEnabled] = useState(false);

  useEffect(() => {
    let active = true;

    async function checkTownConnect() {
      try {
        const response = await fetch(
          `${API_URL}/regional-connect/status`,
          { cache: "no-store" }
        );

        const data = response.ok
          ? await response.json()
          : null;

        if (active) {
          setTownConnectEnabled(data?.enabled === true);
        }
      } catch {
        if (active) setTownConnectEnabled(false);
      }
    }

    checkTownConnect();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setTownConnectPreview(
      process.env.NODE_ENV === "development" &&
      window.location.hostname === "localhost" &&
      new URLSearchParams(window.location.search).get("townPreview") === "1"
    );
  }, []);
  const [showMonthlyOpportunities, setShowMonthlyOpportunities] = useState(false);
  const [driverSidebar, setDriverSidebar] = useState<"dashboard" | "earnings" | "trips" | "deliveries" | "profile" | null | "membership">(null);
  const [loadingScheduled, setLoadingScheduled] = useState(true);
  const [acceptingId, setAcceptingId] = useState<number | null>(null);
  const [startingId, setStartingId] = useState<number | null>(null);
  const [arrivingId, setArrivingId] = useState<number | null>(null);

  const [nowMs, setNowMs] = useState(Date.now());
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [portalDark, setPortalDark] = useState(false);
  useEffect(() => {
    const saved = localStorage.getItem("routex-theme");
    setPortalDark(saved === "dark" || (saved !== "light" && document.documentElement.classList.contains("dark")));
  }, []);
  const togglePortalTheme = () => {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("routex-theme", next ? "dark" : "light");
    setPortalDark(next);
  };
  const [driverRating, setDriverRating] = useState<{
    average_rating: number | null;
    review_count: number;
  }>({
    average_rating: null,
    review_count: 0,
  });
  const [driverReviews, setDriverReviews] = useState<any[]>([]);
  const [appPopup, setAppPopup] = useState<{
    title: string;
    message: string;
    tone?: "info" | "success" | "error";
  } | null>(null);

  const showAppPopup = (
    title: string,
    message: string,
    tone: "info" | "success" | "error" = "info",
  ) => setAppPopup({ title, message, tone });

  const uploadDriverPhoto = async (file: File) => {
    if (!driver?.id || !file) return;

    try {
      setUploadingPhoto(true);

      const formData = new FormData();
      formData.append("photo", file);
      formData.append("driverId", String(driver.id));

      const token = localStorage.getItem("driverToken");

const response = await fetch(`${API_URL}/driver/upload-photo`, {
  method: "POST",
  headers: {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  },
  body: formData,
});
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data?.error || "Could not upload driver photo.");
      }

      const imageUrl = data?.image || data?.driver?.profile_image;

      if (!imageUrl) {
        throw new Error("The photo uploaded, but no image URL was returned.");
      }

      const updatedDriver = {
        ...driver,
        profile_image: imageUrl,
      };

      setDriver(updatedDriver);
      localStorage.setItem("driver", JSON.stringify(updatedDriver));
    } catch (error: any) {
      console.error("DRIVER PHOTO UPLOAD ERROR:", error);
      showAppPopup(
        "RouteX",
        error?.message || "Could not upload driver photo.",
        "error",
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const loadDriverRating = async (driverId: number) => {
    try {
      const response = await fetch(`${API_URL}/drivers/${driverId}/rating`);
      if (!response.ok) return;

      const data = await response.json();
      setDriverRating({
        average_rating:
          data.average_rating !== null ? Number(data.average_rating) : null,
        review_count: Number(data.review_count) || 0,
      });
    } catch (error) {
      console.error("DRIVER RATING ERROR:", error);
    }
  };

  const loadDriverReviews = async (driverId: number) => {
    try {
      const response = await fetch(`${API_URL}/drivers/${driverId}/reviews`);
      if (!response.ok) return;

      const data = await response.json();
      setDriverReviews(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error("DRIVER REVIEWS ERROR:", error);
    }
  };

  const loadDriverEarnings = async () => {
    try {
      const token = localStorage.getItem("driverToken");
      if (!token) throw new Error("Driver login required");
      const response = await fetch(`${API_URL}/drivers/me/earnings`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Earnings unavailable");
      const data = await response.json();
      setEarningsMonths(Array.isArray(data.months) ? data.months : []);
      setEarningsError(false);
    } catch (error) {
      console.error("DRIVER EARNINGS LOAD ERROR:", error);
      setEarningsError(true);
    } finally {
      setEarningsLoading(false);
    }
  };

  const loadPackageDeliveries = async () => {
    const token = localStorage.getItem("driverToken");
    if (!token) return;
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [availableResponse, mineResponse] = await Promise.all([
        fetch(`${API_URL}/driver/package-deliveries/available`, { headers, cache: "no-store" }),
        fetch(`${API_URL}/driver/package-deliveries/mine`, { headers, cache: "no-store" }),
      ]);
      if (!availableResponse.ok || !mineResponse.ok) {
        throw new Error("Unable to load package deliveries.");
      }
      const [available, mine] = await Promise.all([
        availableResponse.json(), mineResponse.json(),
      ]);
      const availableList = Array.isArray(available) ? available : [];
      const currentDeliveryIds = new Set<string>(
        availableList.map((delivery: any) => String(delivery.id))
      );

      if (deliveryAlertTracker.current !== null) {
        const newDeliveries = availableList.filter(
          (delivery: any) =>
            !deliveryAlertTracker.current?.has(String(delivery.id))
        );

        if (newDeliveries.length > 0) {
          showAppPopup(
            "New package delivery",
            newDeliveries.length === 1
              ? "A new package delivery is available. Check Deliveries."
              : `${newDeliveries.length} new package deliveries are available.`,
            "info"
          );

          showNotification(
            "RouteX - New package delivery",
            newDeliveries.length === 1
              ? "A new delivery request is available."
              : `${newDeliveries.length} new delivery requests are available.`
          );
        }
      }

      deliveryAlertTracker.current = currentDeliveryIds;
      setAvailableDeliveries(availableList);
      setMyDeliveries(Array.isArray(mine) ? mine : []);
    } catch (error) {
      console.error("PACKAGE DELIVERY LOAD ERROR:", error);
    } finally {
      setDeliveryLoading(false);
    }
  };

  const changeDeliveryStatus = async (
    deliveryId: number,
    action: "accept" | "collect" | "in-transit" | "complete",
  ) => {
    const token = localStorage.getItem("driverToken");
    if (!token) {
      showAppPopup("Sign in required", "Please sign in again.", "error");
      return;
    }
    try {
      setDeliveryBusyId(deliveryId);
      const response = await fetch(`${API_URL}/driver/package-deliveries/${deliveryId}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(action === "complete" ? { delivery_pin: deliveryPins[deliveryId] || "" } : {}),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error || "Unable to update delivery.");
      if (action === "complete") {
        setDeliveryPins((previous) => ({ ...previous, [deliveryId]: "" }));
      }
      await loadPackageDeliveries();
      await loadDriverRides(Number(driver?.id));
      showAppPopup("Package delivery", action === "complete" ? "Delivery completed. PIN verified." : "Delivery updated successfully.", "success");
    } catch (error: any) {
      showAppPopup("Package delivery", error?.message || "Unable to update delivery.", "error");
    } finally {
      setDeliveryBusyId(null);
    }
  };

  const navigateDelivery = (delivery: any, destination: "pickup" | "dropoff") => {
    const lat = Number(destination === "pickup" ? delivery.pickup_lat : delivery.dropoff_lat);
    const lng = Number(destination === "pickup" ? delivery.pickup_lng : delivery.dropoff_lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) ||
        lat < -90 || lat > 90 || lng < -180 || lng > 180 ||
        (lat === 0 && lng === 0)) {
      showAppPopup("Navigation unavailable", "This delivery has no valid GPS coordinates.", "error");
      return;
    }
    window.open(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`, "_blank", "noopener,noreferrer");
  };

  const cancellationNotificationBusy = useRef(false);
  const cancellationAcknowledgingRef = useRef(false);
  const cancellationAlerted = useRef(new Set<string>());

  const [cancellationNotifications, setCancellationNotifications] =
    useState<Array<{
      id: number;
      title: string;
      message: string;
      created_at: string;
    }>>([]);

  const [acknowledgingCancellation, setAcknowledgingCancellation] =
    useState(false);

  const [cancellationNotificationError, setCancellationNotificationError] =
    useState("");

  const loadCancellationNotifications = async () => {
    if (
      cancellationNotificationBusy.current ||
      cancellationAcknowledgingRef.current
    ) return;

    const token = localStorage.getItem("driverToken");
    if (!token) return;

    cancellationNotificationBusy.current = true;

    try {
      const response = await fetch(
        API_URL + "/driver/cancellation-notifications",
        {
          cache: "no-store",
          headers: { Authorization: "Bearer " + token }
        }
      );

      if (!response.ok) return;

      const data = await response.json();
      if (!Array.isArray(data)) return;

      if (
        cancellationAcknowledgingRef.current ||
        localStorage.getItem("driverToken") !== token
      ) return;

      setCancellationNotifications(data);

      const newItems = data.filter(item =>
        !cancellationAlerted.current.has(String(item.id))
      );

      if (newItems.length) {
        newItems.forEach(item =>
          cancellationAlerted.current.add(String(item.id))
        );

        try {
          navigator.vibrate?.([200, 100, 200]);
        } catch {}

        try {
          if (typeof Notification !== "undefined") {
            showNotification(
              "RouteX - Ride cancelled",
              "A passenger has cancelled a booking. Open RouteX for details."
            );
          }
        } catch {}
      }

    } catch (error) {
      console.error("CANCELLATION NOTIFICATION ERROR:", error);
    } finally {
      cancellationNotificationBusy.current = false;
    }
  };

  const acknowledgeCancellation = async (id: number) => {
    if (
      cancellationAcknowledgingRef.current ||
      cancellationNotificationBusy.current
    ) return;

    const token = localStorage.getItem("driverToken");
    if (!token) return;

    cancellationAcknowledgingRef.current = true;
    setAcknowledgingCancellation(true);
    setCancellationNotificationError("");

    try {
      const response = await fetch(
        API_URL + "/driver/cancellation-notifications/" + id + "/read",
        {
          method: "PATCH",
          headers: { Authorization: "Bearer " + token }
        }
      );

      if (!response.ok) {
        throw new Error("Unable to acknowledge notification.");
      }

      setCancellationNotifications(current =>
        current.filter(item => item.id !== id)
      );

    } catch {
      setCancellationNotificationError(
        "Unable to acknowledge. Please try again."
      );
    } finally {
      cancellationAcknowledgingRef.current = false;
      setAcknowledgingCancellation(false);
    }
  };

  const loadDriverRides = async (driverId: number) => {
    void loadCancellationNotifications();
    if (ridesRefreshInProgress.current) return;
    ridesRefreshInProgress.current = true;
    try {
      const [
        scheduledResponse,
        requestsResponse,
        acceptedResponse,
        inProgressResponse,
        completedResponse,
      ] = await Promise.all([
        fetch(`${API_URL}/scheduled-rides`, { cache: "no-store", headers: { Authorization: `Bearer ${localStorage.getItem("driverToken") || ""}` } }),
        fetch(`${API_URL}/trip-requests`, { cache: "no-store", headers: { Authorization: `Bearer ${localStorage.getItem("driverToken") || ""}` } }),
        fetch(`${API_URL}/accepted-trips`, { cache: "no-store", headers: { Authorization: `Bearer ${localStorage.getItem("driverToken") || ""}` } }),
        fetch(`${API_URL}/in-progress-trips`, { cache: "no-store", headers: { Authorization: `Bearer ${localStorage.getItem("driverToken") || ""}` } }),
        fetch(`${API_URL}/completed-trips`, { cache: "no-store", headers: { Authorization: `Bearer ${localStorage.getItem("driverToken") || ""}` } }),
      ]);

      if ([
        scheduledResponse,
        requestsResponse,
        acceptedResponse,
        inProgressResponse,
        completedResponse,
      ].some((response) => !response.ok)) {
        throw new Error("Unable to load rides. Please sign in again if your session has expired.");
      }

      const [
        scheduledData,
        requestsData,
        acceptedData,
        inProgressData,
        completedData,
      ] = await Promise.all([
        scheduledResponse.json(),
        requestsResponse.json(),
        acceptedResponse.json(),
        inProgressResponse.json(),
        completedResponse.json(),
      ]);

      if (scheduledResponse.ok) {
        const rides = Array.isArray(scheduledData) ? scheduledData : [];
        const previous = scheduledAlertTracker.current;

        if (previous !== null) {
          for (const ride of rides) {
            const id = String(ride.id);
            const currentStatus = String(ride.trip_status || "");
            const previousStatus = previous.get(id);

            if (previousStatus === undefined) {
              showAppPopup(
                "New scheduled booking",
                "A passenger has scheduled a trip. Check Scheduled Rides.",
                "info",
              );
              showNotification(
                "RouteX - New scheduled booking",
                "A new scheduled trip is available to preview.",
              );
            } else if (
              previousStatus !== "Waiting" &&
              currentStatus === "Waiting"
            ) {
              showAppPopup(
                "Scheduled booking ready",
                "A scheduled booking has entered the matching stage.",
                "success",
              );
              showNotification(
                "RouteX - Scheduled booking ready",
                "A scheduled trip has entered the matching stage.",
              );
            }
          }
        }

        scheduledAlertTracker.current = new Map(
          rides.map((ride: any) => [
            String(ride.id),
            String(ride.trip_status || ""),
          ]),
        );

        setScheduledRides(rides);
      }

      if (requestsResponse.ok) {
        setLiveRequests(Array.isArray(requestsData) ? requestsData : []);
      }

      if (acceptedResponse.ok) {
        setAcceptedTrips(
          (Array.isArray(acceptedData) ? acceptedData : []).filter(
            (ride: any) => Number(ride.assigned_driver_id) === Number(driverId),
          ),
        );
      }

      if (inProgressResponse.ok) {
        setInProgressTrips(
          (Array.isArray(inProgressData) ? inProgressData : []).filter(
            (ride: any) => Number(ride.assigned_driver_id) === Number(driverId),
          ),
        );
      }

      if (completedResponse.ok) {
        setCompletedTrips(
          (Array.isArray(completedData) ? completedData : [])
            .filter(
              (ride: any) =>
                Number(ride.assigned_driver_id) === Number(driverId),
            )
            .slice(0, 5),
        );
      }
    } catch (error) {
      console.error("DRIVER RIDES LOAD ERROR:", error);
    } finally {
      ridesRefreshInProgress.current = false;
      setLoadingScheduled(false);
    }
  };

 useEffect(() => {
    const storedDriver = localStorage.getItem("driver");
    const driverToken = localStorage.getItem("driverToken");

    if (!storedDriver || !isValidSessionToken(driverToken)) {
      localStorage.removeItem("driver");
      localStorage.removeItem("driverToken");
      window.location.replace("/driver-login");
      return;
    }

    try {
      const parsedDriver = JSON.parse(storedDriver);
      setDriver(parsedDriver);

      loadDriverRides(Number(parsedDriver.id));
      void loadPackageDeliveries();
      void loadDriverEarnings();
      loadDriverRating(Number(parsedDriver.id));
      loadDriverReviews(Number(parsedDriver.id));

      fetch(`${API_URL}/driver-list`)
        .then((res) => res.json())
        .then((data) => {
          const currentDriver = Array.isArray(data)
            ? data.find(
                (item: any) => Number(item.id) === Number(parsedDriver.id),
              )
            : null;

          setStatus(
            currentDriver?.status === "Available" ? "available" : "offline",
          );
        })
        .catch((error) => console.error("DRIVER STATUS LOAD ERROR:", error));

      const interval = setInterval(() => {
        loadDriverRides(Number(parsedDriver.id));
        void loadPackageDeliveries();
      }, 5000);

      return () => clearInterval(interval);
    } catch (error) {
      console.error("DRIVER STORAGE ERROR:", error);
    }
  }, []);

  /* =========================
     LIVE DRIVER GPS TRACKING
  ========================= */

  useEffect(() => {
    if (!driver?.id || status !== "available") return;

    const sendHeartbeat = async () => {
      try {
        const token = localStorage.getItem("driverToken");

await fetch(`${API_URL}/drivers/${driver.id}/heartbeat`, {
  method: "POST",
  headers: {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  },
});
      } catch (error) {
        console.error("DRIVER HEARTBEAT ERROR:", error);
      }
    };

    sendHeartbeat();

    const interval = window.setInterval(sendHeartbeat, 30000);

    return () => window.clearInterval(interval);
  }, [driver?.id, status]);

  useEffect(() => {
    if (!driver?.id || (status !== "available" && acceptedTrips.length === 0 && inProgressTrips.length === 0)) return;
    if (!navigator.geolocation) return;

    const watchId = navigator.geolocation.watchPosition(
      async (position) => {
        setDriverLocation({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          updatedAt: position.timestamp,
        });
        try {
          const token = localStorage.getItem("driverToken");

await fetch(`${API_URL}/drivers/${driver.id}/location`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  },
  body: JSON.stringify({
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
  }),
});
        } catch (error) {
          console.error("DRIVER LOCATION UPDATE ERROR:", error);
        }
      },

      (error) => {
        console.error("DRIVER GPS WATCH ERROR:", {
          code: error.code,
          message: error.message,
          PERMISSION_DENIED: error.PERMISSION_DENIED,
          POSITION_UNAVAILABLE: error.POSITION_UNAVAILABLE,
          TIMEOUT: error.TIMEOUT,
        });
      },

      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      },
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [driver?.id, status, acceptedTrips.length, inProgressTrips.length]);

  const toggleStatus = async () => {
    if (!driver?.id) return;

    const newStatus = status === "available" ? "Offline" : "Available";

    try {
      let latitude = null;
      let longitude = null;

      if (newStatus === "Available") {
        if (!navigator.geolocation) {
          showAppPopup(
            "Location required",
            "RouteX needs your location before you can go online.",
            "error",
          );
          return;
        }

        const position = await new Promise<GeolocationPosition>(
          (resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, {
              enableHighAccuracy: true,
              timeout: 10000,
            });
          },
        );

        latitude = position.coords.latitude;
        longitude = position.coords.longitude;
      }

   const token = localStorage.getItem("driverToken");

const response = await fetch(`${API_URL}/drivers/${driver.id}/status`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  },
  body: JSON.stringify({
    status: newStatus,
    current_lat: latitude,
    current_lng: longitude,
  }),
});

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
          `HTTP ${response.status}: ${errorData.error || errorData.message || "Unable to update driver status."}`
        );
      }

      setStatus(newStatus === "Available" ? "available" : "offline");
    } catch (error) {
      console.error("DRIVER STATUS ERROR:", error);
      showAppPopup(
        "Unable to change status",
        error instanceof Error
          ? error.message
          : "Unable to update your status.",
        "error",
      );
    }
  };

  const acceptRide = async (ride: any) => {
    const rideId = Number(ride.id);

    const stops = Array.isArray(ride.intermediate_stops)
      ? [...ride.intermediate_stops].sort(
          (a, b) => a.stop_order - b.stop_order
        )
      : [];

    const acknowledgedStops = stops.map(s => ({
      stop_order: Number(s.stop_order),
      address: s.address
    }));

    if (stops.length > 0) {
      const route = [
        `Pickup: ${ride.pickup_address}`,
        ...stops.map(s => `Stop ${s.stop_order}: ${s.address}`),
        `Destination: ${ride.dropoff_address}`,
        `Full fare: R${Number(ride.fare_amount).toFixed(2)}`
      ].join("\n");

      if (!window.confirm(
        `Confirm your full RouteX journey:\n\n${route}\n\nAccept this route?`
      )) return;
    }

    if (!driver?.id) return;

    try {
      setAcceptingId(rideId);

      const token = localStorage.getItem("driverToken");

const sendAcceptance = (allowance?: number) => fetch(
  `${API_URL}/trip-requests/${rideId}/accept`,
  {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ driverId: driver.id, acknowledged_stops: acknowledgedStops, accepted_pickup_allowance: allowance }),
  },
);

      let response = await sendAcceptance();
      let data = await response.json();
      if (response.status === 409 && data.pickup_allowance != null && data.pickup_distance_km != null) {
        const extra = Number(data.pickup_allowance);
        if ([0,10,20,30,40].includes(extra)) {
          if (!window.confirm(`Pickup: ${data.pickup_distance_km} km.\nPickup allowance: R${extra}\nTotal earnings: R${Number(ride.fare_amount) + extra}\nAccept this fare?`)) return;
          response = await sendAcceptance(extra); data = await response.json();
        }
      }
      if (!response.ok) {
        throw new Error(data?.error || "Could not accept this ride.");
      }

      showNotification(
        "Trip Accepted",
        "The ride has been added to your active trips.",
      );
      await loadDriverRides(driver.id);
    } catch (error: any) {
      console.error("ACCEPT RIDE ERROR:", error);
      showAppPopup(
        "RouteX",
        error?.message || "Could not accept this ride.",
        "error",
      );
    } finally {
      setAcceptingId(null);
    }
  };

  useEffect(() => {
    const clock = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    return () => clearInterval(clock);
  }, []);


  const markDriverArrived = async (rideId: number) => {
    if (!driver?.id || arrivingId !== null) return;

    try {
      setArrivingId(rideId);

      const token = localStorage.getItem("driverToken");

      const response = await fetch(
        `${API_URL}/trip-requests/${rideId}/arrived`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data?.error || "Could not confirm arrival.");
      }

      setAcceptedTrips((previous) =>
        previous.map((ride) =>
          ride.id === rideId
            ? { ...ride, driver_arrived_at: data.booking.driver_arrived_at }
            : ride
        )
      );

      await loadDriverRides(driver.id);
    } catch (error: any) {
      showAppPopup(
        "RouteX",
        error?.message || "Could not confirm arrival.",
        "error"
      );
    } finally {
      setArrivingId(null);
    }
  };

  const [cancellingAcceptedId, setCancellingAcceptedId] =
    useState<number | null>(null);

  const cancelAcceptedRide = async (rideId: number) => {
    if (!driver?.id || cancellingAcceptedId !== null) return;

    const reason = window.prompt(
      "Enter your cancellation reason:"
    )?.trim();

    if (!reason) return;

    if (reason.length > 500) {
      showAppPopup("RouteX", "Reason must be under 500 characters.", "error");
      return;
    }

    const safetyConcern = window.confirm(
      "Is this a safety-related cancellation?\n\n" +
      "OK = Yes, stop this booking completely.\n" +
      "Cancel = No, find a replacement driver."
    );

    if (!window.confirm(
      safetyConcern
        ? "Confirm safety cancellation? The booking will be stopped."
        : "Confirm cancellation? RouteX will try to find another driver."
    )) return;

    try {
      setCancellingAcceptedId(rideId);

      const response = await fetch(
        `${API_URL}/trip-requests/${rideId}/cancel`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${localStorage.getItem("driverToken") || ""}`,
          },
          body: JSON.stringify({ reason, safety_concern: safetyConcern }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data?.error || "Unable to cancel ride.");
      }

      setAcceptedTrips(current =>
        current.filter(ride => ride.id !== rideId)
      );

      await loadDriverRides(Number(driver.id));

      showAppPopup(
        "Ride cancelled",
        data.outcome === "requeued"
          ? "RouteX will look for another driver."
          : "The booking has been cancelled.",
        "success"
      );
    } catch (error: any) {
      showAppPopup(
        "RouteX",
        error?.message || "Unable to cancel ride.",
        "error"
      );
    } finally {
      setCancellingAcceptedId(null);
    }
  };

  const startRide = async (rideId: number) => {
    if (!driver?.id) return;

    try {
      setStartingId(rideId);

      const token = localStorage.getItem("driverToken");

const response = await fetch(`${API_URL}/trip-requests/${rideId}/start`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  },
  body: JSON.stringify({ driverId: driver.id }),
});

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data?.error || "Could not start this ride.");
      }

      await loadDriverRides(driver.id);
    } catch (error: any) {
      console.error("START RIDE ERROR:", error);
      showAppPopup(
        "RouteX",
        error?.message || "Could not start this ride.",
        "error",
      );
    } finally {
      setStartingId(null);
    }
  };

  const nextRideStop = (ride: any) => {
    const stops = Array.isArray(ride.intermediate_stops)
      ? [...ride.intermediate_stops].sort(
          (a, b) => a.stop_order - b.stop_order
        )
      : [];

    return stops.find(
      (stop) => !stop.arrived_at || !stop.departed_at
    );
  };

  const navigateRideLeg = (ride: any) => {
    const stop = nextRideStop(ride);

    const rawLat = stop ? stop.lat : ride.destination_lat;
    const rawLng = stop ? stop.lng : ride.destination_lng;

    const lat = Number(rawLat);
    const lng = Number(rawLng);

    if (
      rawLat == null || rawLng == null ||
      String(rawLat).trim() === "" ||
      String(rawLng).trim() === "" ||
      !Number.isFinite(lat) || !Number.isFinite(lng) ||
      Math.abs(lat) > 90 || Math.abs(lng) > 180 ||
      (lat === 0 && lng === 0)
    ) {
      showAppPopup(
        "Navigation",
        "Location coordinates are unavailable.",
        "error"
      );
      return;
    }

    window.open(
      `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  const progressRideStop = async (ride: any) => {
    const stop = nextRideStop(ride);

    if (!driver?.id || !stop || stopProgressLock.current) return;

    const action = stop.arrived_at ? "depart" : "arrive";

    stopProgressLock.current = true;
    setStopBusyId(ride.id);

    try {
      const token = localStorage.getItem("driverToken");

      if (!token) throw new Error("Please sign in again.");

      const response = await fetch(
        `${API_URL}/trip-requests/${ride.id}/stops/${stop.stop_order}/progress`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data?.error || "Unable to update stop.");
      }

      await loadDriverRides(Number(driver.id));

    } catch (error: any) {
      showAppPopup(
        "RouteX",
        error?.message || "Unable to update stop.",
        "error"
      );
    } finally {
      stopProgressLock.current = false;
      setStopBusyId(null);
    }
  };

  const completeRide = async (rideId: number) => {
    if (!driver?.id) return;

    try {
      setCompletingId(rideId);

      const token = localStorage.getItem("driverToken");

const response = await fetch(
  `${API_URL}/trip-requests/${rideId}/complete`,
  {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ driverId: driver.id }),
  },
);

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data?.error || "Could not complete this ride.");
      }

      await loadDriverRides(driver.id);
      await loadDriverEarnings();
    } catch (error: any) {
      console.error("COMPLETE RIDE ERROR:", error);
      showAppPopup(
        "RouteX",
        error?.message || "Could not complete this ride.",
        "error",
      );
    } finally {
      setCompletingId(null);
    }
  };

  // Compact display only; original addresses remain unchanged for GPS/navigation.
  const shortDeliveryAddress = (value: unknown) => {
    const parts = String(value || "Address unavailable").split(",").map((part) => part.trim()).filter(Boolean);
    if (parts.length <= 3) return parts.join(", ");
    const upington = parts.findIndex((part) => /^Upington$/i.test(part));
    if (upington >= 0) return parts.slice(0, upington + 1).join(", ");
    return parts.slice(0, 3).join(", ");
  };

  const formatRideDate = (value: string) =>
    new Date(value).toLocaleDateString("en-ZA", {
      day: "numeric",
      month: "short",
    });

  const formatRideTime = (value: string) =>
    new Date(value).toLocaleTimeString("en-ZA", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });

  return (
    <AuthGuard>

      {(townConnectEnabled || townConnectPreview) && showTownConnect && (
        <div className="fixed inset-0 z-[100] overflow-y-auto bg-[#e9edf4] text-[#263750] dark:bg-[#262b34] dark:text-white">
          <div className="mx-auto w-full max-w-[790px] px-5 pb-10 pt-6">
            <button
              type="button"
              onClick={() => setShowTownConnect(false)}
              className="mb-5 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-[4px_4px_9px_#cdd1da,-4px_-4px_9px_#ffffff] dark:shadow-[4px_4px_9px_#171b22,-4px_-4px_9px_#3c4350]"
            >
              &larr; Back to dashboard
            </button>

            <TownConnectDriver />
          </div>
        </div>
      )}

      {showMembershipPage && (
        <div className="fixed inset-0 z-[100] overflow-y-auto bg-[#e9edf4] dark:bg-[#262b34] text-[#17191f] dark:text-[#f5f6f8]">
          <div className="mx-auto w-full max-w-[790px] px-5 pb-10 pt-6">
            <button
              type="button"
              onClick={() => { setShowMonthlyOpportunities(false); setShowMembershipPage(false); }}
              className="mb-6 rounded-xl px-4 py-3 text-sm font-semibold shadow-[4px_4px_9px_#cdd1da,-4px_-4px_9px_#ffffff] dark:shadow-[4px_4px_9px_#171b22,-4px_-4px_9px_#3c4350]"
            >
              &larr; Back to dashboard
            </button>

            {showMonthlyOpportunities ? (
          <MonthlyTransportPanel driverName={driver?.full_name || "Driver"} onOpenMembership={() => setShowMonthlyOpportunities(false)} />
        ) : (
          <DriverMembershipPanel />
        )}
          </div>
        </div>
      )}

      <main className="min-h-[100dvh] bg-[#e9edf4] dark:bg-[#262b34] text-[#17191f] dark:text-[#f5f6f8]">
        <div className="mx-auto min-h-[100dvh] w-full max-w-[790px] px-5 pb-10">
          {/* FULL-WIDTH DRIVER HERO — matches passenger portal */}
          <header className="relative -mx-5 overflow-hidden rounded-b-[32px] bg-gradient-to-br from-[#172c42] via-[#253e57] to-[#d9674d] px-5 pb-5 pt-4 text-white shadow-[0_14px_30px_rgba(30,39,53,0.20)]">
            <div className="relative z-10 flex items-start justify-between gap-2">
              <div className="flex items-center gap-3 pt-1">
              <button type="button" aria-label="Open driver menu" onClick={() => setDriverSidebar("dashboard")} className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-white/30 bg-white/10 shadow-[3px_3px_9px_#1115,inset_1px_1px_2px_#fff4]">
                <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
              </button>
              <span className="whitespace-nowrap text-[15px] font-semibold tracking-[.15em]">ROUTE<span className="text-[#ff987f]">X</span></span>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2">
                <button type="button" onClick={togglePortalTheme} aria-label="Switch between light and dark mode" aria-pressed={portalDark} className="relative h-[34px] w-[64px] shrink-0 rounded-full bg-[#e4e8ee] shadow-[inset_3px_3px_6px_#aab0bc,inset_-3px_-3px_6px_#fff]">
                  <span className="absolute left-[9px] top-[7px] text-sm text-[#f59a40]">☀</span><span className="absolute right-[9px] top-[7px] text-sm text-[#657084]">☾</span>
                  <span className={`absolute top-1 left-1 grid h-[26px] w-[26px] place-items-center rounded-full bg-white text-[#f28c3f] shadow-md transition-transform ${portalDark ? "translate-x-[30px]" : ""}`}>{portalDark ? "☾" : "☀"}</span>
                </button>
                <div className="flex flex-col items-center">
                  <div className="relative h-[108px] w-[108px]">
                    <label htmlFor="routex-driver-photo" className="absolute inset-0 block cursor-pointer rounded-full border-[4px] border-white bg-[#e9edf4] p-1 shadow-[6px_7px_16px_rgba(9,21,37,.48),-3px_-3px_10px_rgba(255,255,255,.24)]" title="Change driver profile photo">
                      <span className="block h-full w-full overflow-hidden rounded-full bg-[#e9edf4] shadow-[inset_3px_3px_7px_#bbc2cf,inset_-3px_-3px_7px_#ffffff]">
                        {driver?.profile_image ? <img src={driver.profile_image} alt={driver?.full_name || "Driver"} className="h-full w-full object-cover"/> : <span className="grid h-full w-full place-items-center text-2xl font-semibold text-[#d9674d]">{driver?.full_name?.charAt(0)?.toUpperCase() || "D"}</span>}
                      </span>
                    </label>
                    <input id="routex-driver-photo" type="file" accept="image/*" disabled={uploadingPhoto} className="sr-only" onChange={(event) => {const file=event.target.files?.[0];if(file) void uploadDriverPhoto(file);event.currentTarget.value="";}}/>
                    <span title={status === "available" ? "Online" : "Offline"} className={`absolute bottom-1 right-1 z-10 h-3 w-3 rounded-full border-2 border-white shadow-[1px_2px_5px_rgba(0,0,0,.25)] ${status === "available" ? "bg-[#31bf78]" : "bg-[#9ca5b4]"}`} />
                  </div>
                  <span className="mt-1 text-xs text-white/85">{uploadingPhoto ? "Uploading…" : "Profile"}</span>
                </div>
              </div>
            </div>
            <div className="relative z-10 mt-2">
              <h1 className="text-[35px] font-semibold leading-tight tracking-[-.045em] sm:text-[39px]">Hi, {driver?.full_name?.trim()?.split(/\s+/)?.[0] || "Driver"}</h1>
              <p className="mt-1.5 flex items-center gap-2 text-xs text-white/85"><span className="text-[#ffb39b]">★</span>{driverRating.average_rating !== null ? driverRating.average_rating.toFixed(1) : "New driver"}</p>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-2 rounded-[15px] border border-white/25 bg-white/[.12] px-2.5 py-1.5 shadow-[5px_6px_12px_rgba(14,28,45,.26),-2px_-2px_6px_rgba(255,255,255,.12),inset_1px_1px_1px_rgba(255,255,255,.17)]">
                  <span className={`h-1.5 w-1.5 rounded-full ${status === "available" ? "bg-[#60e6a0]" : "bg-[#d1d6df]"}`} />
                  <span className="min-w-[37px] text-[11px] font-medium">{status === "available" ? "Online" : "Offline"}</span>
                  <button type="button" role="switch" aria-checked={status === "available"} aria-label="Toggle driver availability" onClick={toggleStatus} className={`relative h-[26px] w-[45px] rounded-full border border-white/20 shadow-[inset_3px_3px_6px_rgba(0,0,0,.26),inset_-2px_-2px_4px_rgba(255,255,255,.15)] transition-colors ${status === "available" ? "bg-[#ff6846]" : "bg-[#a7b0be]/75"}`}><span className={`absolute top-[3px] h-[18px] w-[18px] rounded-full bg-white shadow-[2px_3px_5px_rgba(0,0,0,.26),inset_1px_1px_2px_#fff] transition-all ${status === "available" ? "left-[23px]" : "left-[3px]"}`} /></button>
                </div>
                <div className="rounded-xl border border-white/25 bg-white/10 px-3 py-2 text-[12px] font-medium text-white [&_button]:text-white [&_a]:text-white"><LogoutButton /></div>
              </div>

            </div>
          </header>

          {(townConnectEnabled || townConnectPreview) && (
            <button
              type="button"
              onClick={() => setShowTownConnect(true)}
              className="mt-6 flex w-full items-center gap-4 rounded-[20px] bg-[#e9edf5] p-4 text-left shadow-[6px_6px_14px_#c7cbd4,-6px_-6px_14px_#ffffff] dark:bg-[#292e37] dark:shadow-[6px_6px_14px_#171b22,-6px_-6px_14px_#3b424e]"
            >
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#dce4ef] text-[#ef6849] dark:bg-[#303c4e]">
                <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <rect x="4" y="3" width="16" height="16" rx="4"/>
                  <path d="M4 12h16M8 19v2M16 19v2M8 7h8"/>
                  <circle cx="8" cy="15" r="1"/>
                  <circle cx="16" cy="15" r="1"/>
                </svg>
              </span>

              <span className="min-w-0 flex-1">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-[#ef6849]">Extra earning opportunity</span>
                <span className="mt-1 block text-[17px] font-semibold">Town Connect</span>
                <span className="mt-1 block text-[11px] opacity-70">Earn by travelling between towns</span>
              </span>

              <span className="text-xl text-[#ef6849]">&rsaquo;</span>
            </button>
          )}

          {process.env.NEXT_PUBLIC_ROUTEX_REGIONAL_OFFERS_ENABLED === "true" && <DriverRegionalOffers isAvailable={status === "available"} />}

          {/* PACKAGE DELIVERIES — separate from passenger rides */}
          <section className="mt-7">
            <p className="text-[9px] font-extrabold uppercase tracking-[0.15em] text-[#ff6846]">Extra earning opportunity</p>
            <h3 className="mt-1 text-[19px] font-semibold">Package deliveries</h3>
            <p className="mt-1 text-[10px] text-[#777b83] dark:text-[#b1b5c0]">Collect parcels, navigate to recipients and confirm delivery with their six-digit PIN.</p>
            {deliveryLoading && <p className="mt-3 text-[10px]">Loading deliveries...</p>}
            {myDeliveries.filter((d) => d.status !== "delivered" && d.status !== "cancelled").map((delivery) => (
              <article key={`mine-${delivery.id}`} className="mt-4 space-y-4 text-[#17191f] dark:text-white">
                <div className="flex items-start justify-between gap-3 rounded-[22px] bg-white p-5 shadow-[7px_7px_18px_rgba(30,48,74,.12),-6px_-6px_18px_rgba(255,255,255,.9)] dark:bg-[#252b35]">
                  <div>
                    <p className="text-[10px] uppercase text-[#666] dark:text-[#bec6d0]">Package delivery</p>
                    <h4 className="mt-1 text-[20px] font-semibold">PX-{String(delivery.id).padStart(4, "0")}</h4>
                    <p className="mt-1 text-[12px] text-[#666] dark:text-[#bec6d0]">{delivery.parcel_description || delivery.parcel_size || "Parcel"}</p>
                  </div>
                  <div className="text-right">
                    <span className="inline-block rounded-full bg-[#eaf8ef] shadow-[3px_3px_7px_rgba(30,48,74,.1),-3px_-3px_7px_#ffffff] px-2.5 py-1 text-[12px] font-medium capitalize text-[#168745] dark:bg-[#214938] dark:text-[#8ce6af]">{String(delivery.status).replace(/_/g, " ")}</span>
                    <p className="mt-1 text-[20px] font-semibold">R{Number(delivery.fare_amount || 0).toFixed(0)}</p>
                  </div>
                </div>
                {delivery.delivery_type === "scheduled" && delivery.scheduled_pickup_at && (
                  <div className="mt-4 flex items-center gap-3 rounded-[19px] bg-white p-3 shadow-[inset_4px_4px_10px_rgba(30,48,74,.08),inset_-4px_-4px_10px_#ffffff]">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-white text-[#ff6846] shadow-[4px_4px_10px_rgba(30,48,74,.14),-4px_-4px_10px_#ffffff] dark:bg-[#343b46] dark:text-[#d5d9df]">
                      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M8 14h2M14 14h2M8 18h2"/></svg>
                    </span>
                    <div className="min-w-0 flex-1"><p className="text-[12px] text-[#666] dark:text-[#bec6d0]">Scheduled collection</p><p className="mt-1 text-[16px] font-semibold">{new Date(delivery.scheduled_pickup_at).toLocaleDateString("en-ZA", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p></div>
                    <div className="shrink-0 text-right"><p className="text-[12px] text-[#666] dark:text-[#bec6d0]">Time</p><p className="mt-1 text-[19px] font-semibold text-[#ff6846] dark:text-white">{new Date(delivery.scheduled_pickup_at).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", hour12: false })}</p></div>
                  </div>
                )}
                <div className="mt-4 rounded-[19px] bg-white px-4 py-3 shadow-[inset_4px_4px_10px_rgba(30,48,74,.09),inset_-4px_-4px_10px_#ffffff] dark:bg-[#343b46]">
                  <div className="flex items-start gap-3"><span className="mt-0.5 text-[20px] leading-none text-[#666] dark:text-[#d0d5dd]" aria-hidden="true">◉</span><div className="min-w-0"><p className="text-[11px] uppercase text-[#666] dark:text-[#bec6d0]">Collection</p><p className="mt-1 text-[15px] font-medium leading-5">{shortDeliveryAddress(delivery.pickup_address)}</p></div></div>
                  <div className="ml-[7px] my-2 h-5 border-l border-dashed border-[#d6d6d6] dark:border-[#697384]" />
                  <div className="flex items-start gap-3"><svg className="mt-0.5 shrink-0 text-[#ff4d42]" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg><div className="min-w-0"><p className="text-[11px] uppercase text-[#666] dark:text-[#bec6d0]">Destination</p><p className="mt-1 text-[15px] font-medium leading-5">{shortDeliveryAddress(delivery.dropoff_address)}</p></div></div>
                </div>
                {(delivery.recipient_name || delivery.recipient_phone) && (
                  <div className="mt-3 rounded-[19px] bg-white px-4 py-3 shadow-[inset_4px_4px_10px_rgba(30,48,74,.09),inset_-4px_-4px_10px_#ffffff] dark:bg-[#343b46]">
                    <div className="flex items-center gap-2"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="7" r="4"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/></svg><h5 className="text-[15px] font-medium">Recipient details</h5></div>
                    <div className="mt-3 flex items-end justify-between gap-3"><div className="min-w-0"><p className="text-[16px] font-medium">{delivery.recipient_name || "Name unavailable"}</p>{delivery.recipient_phone && <p className="mt-1 text-[14px] text-[#777] dark:text-[#bec6d0]">{delivery.recipient_phone}</p>}</div>
                    {delivery.recipient_phone && <a href={`tel:${delivery.recipient_phone}`} aria-label="Call recipient" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#08a452] hover:bg-[#dff4e8] dark:hover:bg-[#29483b]"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2A19.79 19.79 0 0 1 3.09 5.18 2 2 0 0 1 5.08 3h3a2 2 0 0 1 2 1.72l.4 2.81a2 2 0 0 1-.57 1.7L8.2 10.94a16 16 0 0 0 4.86 4.86l1.71-1.71a2 2 0 0 1 1.7-.57l2.81.4A2 2 0 0 1 22 16.92Z"/></svg></a>}</div>
                  </div>
                )}
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {(delivery.status === "accepted" || delivery.status === "collected" || delivery.status === "in_transit") && <button type="button" onClick={() => navigateDelivery(delivery, delivery.status === "accepted" ? "pickup" : "dropoff")} className="flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-[18px] bg-[#202d40] shadow-[4px_6px_12px_rgba(30,48,74,.23)] px-2 py-3 text-[12px] font-semibold text-white"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m21 3-8 18-2.5-7.5L3 11z"/></svg>{delivery.status === "accepted" ? "Navigate to collection" : "Navigate to recipient"}</button>}
                  {delivery.status === "accepted" && <button type="button" disabled={deliveryBusyId !== null} onClick={() => void changeDeliveryStatus(delivery.id, "collect")} className="flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-[18px] bg-[#ff6846] shadow-[4px_6px_12px_rgba(255,104,70,.23)] px-2 py-3 text-[12px] font-semibold text-white disabled:opacity-50"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 7 9-4 9 4-9 4-9-4ZM3 7v10l9 4 9-4V7M12 11v10M7 5l9 4"/></svg>{deliveryBusyId === delivery.id ? "Updating…" : "Confirm collected"}</button>}
                  {delivery.status === "collected" && <button type="button" disabled={deliveryBusyId !== null} onClick={() => void changeDeliveryStatus(delivery.id, "in-transit")} className="flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-[18px] bg-[#ff6846] shadow-[4px_6px_12px_rgba(255,104,70,.23)] px-2 py-3 text-[12px] font-semibold text-white disabled:opacity-50">{deliveryBusyId === delivery.id ? "Updating…" : "Start delivery"}</button>}
                </div>
                {(delivery.status === "collected" || delivery.status === "in_transit") && <div className="mt-3 rounded-[16px] bg-white p-4 shadow-[inset_4px_4px_10px_rgba(30,48,74,.09),inset_-4px_-4px_10px_#ffffff] dark:bg-[#343b46]">
                  <h5 className="text-[15px] font-semibold">Complete package delivery</h5><p className="mt-1 text-[12px] leading-5 text-[#666] dark:text-[#bec6d0]">Ask the recipient for the six-digit delivery PIN.</p>
                  <label className="mt-3 block text-[12px] font-medium" htmlFor={`delivery-pin-${delivery.id}`}>Recipient's delivery PIN</label>
                  <input id={`delivery-pin-${delivery.id}`} type="text" inputMode="numeric" autoComplete="off" maxLength={6} value={deliveryPins[delivery.id] || ""} onChange={(event) => setDeliveryPins((previous) => ({ ...previous, [delivery.id]: event.target.value.replace(/\D/g, "").slice(0, 6) }))} placeholder="Enter six-digit PIN" className="mt-2 w-full rounded-[13px] border border-[#c7cdd7] bg-white px-4 py-3 text-[18px] tracking-[.25em] text-[#1c2533]" />
                  <button type="button" disabled={deliveryBusyId !== null || !/^\d{6}$/.test(deliveryPins[delivery.id] || "")} onClick={() => void changeDeliveryStatus(delivery.id, "complete")} className="mt-3 w-full rounded-[14px] bg-[#ff6846] shadow-[4px_6px_12px_rgba(255,104,70,.23)] px-2 py-3 text-[12px] font-semibold text-white disabled:opacity-50">{deliveryBusyId === delivery.id ? "Verifying…" : "Verify PIN & complete delivery"}</button>
                </div>}
              </article>
            ))}
            <h4 className="mt-5 text-[13px] font-semibold">Available package requests ({availableDeliveries.length})</h4>
            {!deliveryLoading && availableDeliveries.length === 0 && <p className="mt-3 rounded-[16px] p-4 text-center text-[10px] text-[#777b83] dark:text-[#b1b5c0]">No package deliveries available right now.</p>}
            {availableDeliveries.map((delivery) => (
              <div key={`available-${delivery.id}`} className="mt-3 rounded-[20px] bg-[#e9edf4] p-4 shadow-[5px_5px_12px_#c4c6ca,-5px_-5px_12px_#ffffff] dark:bg-[#1c1e24] dark:shadow-[7px_7px_16px_#101116,-7px_-7px_16px_#30333d]">
                <div className="flex items-center justify-between gap-2"><p className="text-[12px] font-semibold">{delivery.delivery_type === "scheduled" ? "Scheduled delivery" : "Deliver now"}</p><p className="text-[16px] font-semibold text-[#ff6846]">R{Number(delivery.fare_amount || 0).toFixed(0)}</p></div>
                <p className="mt-2 text-[12px] text-[#515d70] dark:text-[#c7cfdb]">{delivery.parcel_size || "Parcel"} · {delivery.parcel_description || "Package"}</p>
                <div className="mt-4 flex items-center gap-3 rounded-[16px] border border-white/60 bg-[#e9edf4] p-3 dark:border-white/10 dark:bg-[#292e38]">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#dce2eb] text-lg font-semibold text-[#ff6846] dark:bg-[#343d4b]">
                    {(delivery.passenger_profile_image || delivery.customer_profile_image || delivery.sender_profile_image || delivery.profile_image) ? <img src={String(delivery.passenger_profile_image || delivery.customer_profile_image || delivery.sender_profile_image || delivery.profile_image)} alt="Customer" className="h-full w-full object-cover" /> : String(delivery.passenger_name || delivery.customer_name || delivery.sender_name || "C").charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[9px] text-[#748198] dark:text-[#abb4c3]">Customer</p>
                    <p className="truncate text-[13px] font-semibold">{delivery.passenger_name || delivery.customer_name || delivery.sender_name || delivery.sender_full_name || "Customer details unavailable"}</p>
                    {(delivery.passenger_phone || delivery.customer_phone || delivery.sender_phone) && <a href={`tel:${delivery.passenger_phone || delivery.customer_phone || delivery.sender_phone}`} className="mt-1 inline-block text-[11px] text-[#ed684b]">{delivery.passenger_phone || delivery.customer_phone || delivery.sender_phone}</a>}
                  </div>
                </div>
                <RouteBox pickup={delivery.pickup_address} destination={delivery.dropoff_address} />
                {delivery.scheduled_pickup_at && (
                  <div className="mt-4 flex flex-wrap items-center gap-3 rounded-[16px] border border-white/70 bg-[#e9edf4] px-4 py-3 dark:border-white/10 dark:bg-[#303743]">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#e0e5ee] text-[#e56548] dark:bg-[#3c4554]" aria-hidden="true">
                      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/></svg>
                    </div>
                    <div className="min-w-[130px] flex-1">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#69758a] dark:text-[#c3cad7]">Collection date</p>
                      <p className="mt-0.5 text-[15px] font-semibold">{new Date(delivery.scheduled_pickup_at).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" })}</p>
                    </div>
                    <div className="rounded-xl bg-[#e1e5ee] px-4 py-2 dark:bg-[#3c4554]">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#69758a] dark:text-[#c3cad7]">Time</p>
                      <p className="text-[17px] font-semibold text-[#d85e44] dark:text-[#ff987f]">{new Date(delivery.scheduled_pickup_at).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", hour12: false })}</p>
                    </div>
                  </div>
                )}
                <button type="button" disabled={status !== "available" || deliveryBusyId !== null} onClick={() => void changeDeliveryStatus(delivery.id, "accept")} className="mt-4 w-full rounded-[13px] bg-[#ff6846] px-3 py-3.5 text-[13px] font-semibold text-white disabled:opacity-50">{status === "available" ? "Accept package delivery" : "Go online to accept"}</button>
              </div>
            ))}
          </section>

          {/* SCHEDULED RIDES */}
          <section className="mt-7">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <p className="text-[8px] font-extrabold uppercase tracking-[0.15em] text-[#ff6846]">
                  Coming up
                </p>
                <h3 className="mt-0.5 text-[22px] font-semibold tracking-tight tracking-[-0.035em]">
                  Scheduled rides
                </h3>
              </div>

              {scheduledRides.length > 0 && (
                <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-[#17191f] dark:bg-[#30333d] px-2 text-[8px] font-semibold text-white">
                  {scheduledRides.length}
                </span>
              )}
            </div>

            {loadingScheduled ? (
              <div className="rounded-[20px] bg-[#e9edf5] dark:bg-[#242b39] p-4 text-center shadow-[inset_3px_3px_7px_#c7c9ce,inset_-3px_-3px_7px_#ffffff] dark:shadow-[inset_3px_3px_8px_#101116,inset_-3px_-3px_8px_#30333d]">
                <p className="text-[9px] font-bold text-[#92959b] dark:text-[#a9acb6]">
                  Loading scheduled rides...
                </p>
              </div>
            ) : scheduledRides.length === 0 ? (
              <div className="rounded-[20px] bg-[#e9edf5] dark:bg-[#242b39] p-4 text-center shadow-[inset_3px_3px_7px_#c7c9ce,inset_-3px_-3px_7px_#ffffff] dark:shadow-[inset_3px_3px_8px_#101116,inset_-3px_-3px_8px_#30333d]">
                <p className="text-[9px] font-bold text-[#92959b] dark:text-[#a9acb6]">
                  No upcoming scheduled rides.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {scheduledRides.map((ride) => {
                  const matchingActive =
                    ride.booking_status === "Waiting" ||
                    ride.trip_status === "Waiting";

                  return (
                    <div
                      key={ride.id}
                      className="rounded-[23px] bg-[#e9edf5] dark:bg-[#242b39] p-4 shadow-[6px_6px_14px_#c3c5ca,-6px_-6px_14px_#ffffff] dark:shadow-[7px_7px_16px_#101116,-7px_-7px_16px_#30333d]"
                    >
                      <PassengerInfo ride={ride} />
<div className="mt-3 rounded-[16px] bg-[#263750] p-3 text-white text-xs">
                        <div className="grid grid-cols-2 gap-3">
                          <div><p className="text-white/70">Pickup from current location</p><strong>{ride.pickup_distance_km == null ? "Unavailable" : `${ride.pickup_distance_km} km`}</strong></div>
                          <div><p className="text-white/70">Passenger journey</p><strong>{ride.distance_km == null ? "Unavailable" : `${ride.distance_km} km`}</strong></div>
                        </div>
                        <p className="mt-2">Total driving distance: {ride.total_distance_km == null ? "Unavailable" : `${ride.total_distance_km} km`}</p>
                        {Number(ride.pickup_allowance_max || 0) > 0 && <p className="mt-2">{ride.estimated_pickup_allowance == null ? "Pickup allowance unavailable" : !ride.pickup_allowance_within_cap ? "Pickup exceeds passenger approval" : `Estimated allowance R${ride.estimated_pickup_allowance} | Total R${Number(ride.fare_amount) + Number(ride.estimated_pickup_allowance)}`}</p>}
                      </div>

                      <div className="mt-4 grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                        <div>
                          <p className="text-[8px] font-extrabold uppercase tracking-[0.11em] text-[#92959b] dark:text-[#a9acb6]">
                            Pickup
                          </p>
                          <p className="mt-0.5 text-[19px] font-semibold tracking-[-0.04em]">
                            {formatRideDate(ride.scheduled_pickup_at)}
                          </p>
                        </div>

                        <div className="rounded-[14px] bg-[#17191f] dark:bg-[#30333d] px-3.5 py-2 text-center text-white">
                          <p className="text-[7px] font-bold uppercase tracking-[0.1em] text-white/45">
                            Time
                          </p>
                          <p className="text-[15px] font-semibold">
                            {formatRideTime(ride.scheduled_pickup_at)}
                          </p>
                        </div>

                        <div className="col-span-2 flex min-w-0 flex-wrap items-start justify-between gap-2">
                          <p className="text-[10px] font-semibold">Scheduled ride</p>

                          <div className="min-w-0 max-w-full text-right">
                            <p className="text-[7px] font-extrabold uppercase tracking-[0.1em] text-[#92959b] dark:text-[#a9acb6]">
                              Full fare
                            </p>

                            <p className="mt-0.5 text-[22px] font-semibold tracking-tight">
                              R{Number(ride.fare_amount || 0).toFixed(0)}
                            </p>
                            <RouteXCapacityLabel ride={ride} />

                            {Number(ride.discount_amount || 0) > 0 && (
                              <div className="mt-1">
                                <p className="text-[9px] font-semibold text-[#ff6846]">
                                  Passenger pays R
                                  {Number(
                                    ride.passenger_amount ?? Math.max(0, Number(ride.fare_amount || 0) - Number(ride.discount_amount || 0)),
                                  ).toFixed(0)}
                                </p>

                                <p className="mt-0.5 text-[8px] font-semibold text-[#92959b] dark:text-[#a9acb6]">
                                  RouteX reimbursement R
                                  {Number(ride.discount_amount).toFixed(0)}
                                </p>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 rounded-[16px] bg-[#e9edf5] dark:bg-[#242b39] px-3.5 py-3 shadow-[inset_2px_2px_5px_#c7c9ce,inset_-2px_-2px_5px_#ffffff] dark:shadow-[inset_3px_3px_8px_#101116,inset_-3px_-3px_8px_#30333d]">
                        <div className="flex items-center gap-2.5">
                          <span className="h-[10px] w-[10px] shrink-0 rounded-full border-[3px] border-[#17191f] dark:border-[#f0f1f5]" />
                          <p className="min-w-0 flex-1 break-words text-[10px] font-semibold">
                            {ride.pickup_address}
                          </p>
                        </div>
                        <div className="ml-[4px] my-1 h-3 border-l border-dashed border-[#b6b9bf] dark:border-[#50545f]" />
                        <div className="flex items-center gap-2.5">
                          <span className="h-[10px] w-[10px] shrink-0 rounded-[3px] bg-[#ff6846]" />
                          <p className="min-w-0 flex-1 break-words text-[10px] font-semibold">
                            {ride.dropoff_address}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 flex items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] text-[#ff6846] shadow-[inset_2px_2px_5px_#c5c7cc,inset_-2px_-2px_5px_#ffffff] dark:shadow-[inset_3px_3px_8px_#101116,inset_-3px_-3px_8px_#30333d]">
                          <ClockIcon />
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="text-[9px] font-semibold">
                            {matchingActive
                              ? "Driver matching is open"
                              : `Matching opens at ${formatRideTime(ride.matching_opens_at)}`}
                          </p>
                          <p className="mt-0.5 text-[8px] font-semibold leading-3.5 text-[#8b8e95] dark:text-[#a9acb6]">
                            {matchingActive
                              ? "This scheduled ride is available to accept now."
                              : "Accept becomes available 90 min before pickup."}
                          </p>
                        </div>

                        <div className="rounded-[10px] bg-[#e9edf5] dark:bg-[#242b39] px-2.5 py-2 text-center shadow-[inset_2px_2px_4px_#c7c9ce,inset_-2px_-2px_4px_#ffffff] dark:shadow-[inset_3px_3px_8px_#101116,inset_-3px_-3px_8px_#30333d]">
                          <p className="text-[7px] font-bold uppercase tracking-[0.08em] text-[#9a9da3] dark:text-[#a9acb6]">
                            Booking
                          </p>
                          <p className="mt-0.5 text-[8px] font-semibold">
                            BK-{ride.id.toString().padStart(4, "0")}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={
                          !matchingActive ||
                          status !== "available" ||
                          acceptingId === ride.id
                        }
                        onClick={() => acceptRide(ride)}
                        className={`mt-3 w-full rounded-[14px] py-2.5 text-[9px] font-semibold transition active:scale-[0.985] ${
                          matchingActive && status === "available"
                            ? "bg-[#17191f] dark:bg-[#30333d] text-white shadow-[3px_3px_7px_#c4c6ca,-3px_-3px_7px_#ffffff] dark:shadow-[7px_7px_16px_#101116,-7px_-7px_16px_#30333d]"
                            : "cursor-not-allowed bg-[#d3d5da] dark:bg-[#30333d] text-[#8f9298] dark:text-[#a9acb6] shadow-[inset_2px_2px_5px_#c2c4c9,inset_-2px_-2px_5px_#ffffff] dark:shadow-[inset_3px_3px_8px_#101116,inset_-3px_-3px_8px_#30333d]"
                        }`}
                      >
                        {acceptingId === ride.id
                          ? "Accepting..."
                          : status !== "available"
                            ? "Go online to accept"
                            : matchingActive
                              ? "Accept scheduled ride"
                              : `Available to accept at ${formatRideTime(ride.matching_opens_at)}`}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* ACCEPTED RIDE NOW */}
          {acceptedTrips.filter((ride) => ride.ride_type !== "scheduled")
            .length > 0 && (
            <section className="mt-7">
              <p className="text-[8px] font-extrabold uppercase tracking-[0.15em] text-[#ed704d]">
                Driver assigned
              </p>
              <h3 className="mt-1 text-[19px] font-semibold tracking-[-0.035em]">
                Accepted ride
              </h3>

              <div className="mt-4 space-y-4">
                {acceptedTrips
                  .filter((ride) => ride.ride_type !== "scheduled")
                  .map((ride) => (
                    <div
                      key={ride.id}
                      className="rounded-[24px] bg-[#e9edf5] dark:bg-[#242b39] p-4 shadow-[8px_8px_20px_rgba(31,45,72,0.11),-7px_-7px_18px_rgba(255,255,255,0.95)] dark:shadow-[7px_7px_18px_rgba(0,0,0,0.08),-7px_-7px_18px_rgba(48,51,61,0.85)]"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#e9edf5] dark:bg-[#242b39] shadow-[inset_3px_3px_6px_#c5c7cc,inset_-3px_-3px_6px_#ffffff] dark:shadow-[inset_3px_3px_8px_#101116,inset_-3px_-3px_8px_#30333d]">
                            {ride.passenger_profile_image ? (
                              <img
                                src={ride.passenger_profile_image}
                                alt={
                                  ride.full_name ||
                                  ride.passenger_name ||
                                  "Passenger"
                                }
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <span className="text-[15px] font-semibold text-[#ed704d]">
                                {(ride.full_name || ride.passenger_name || "P")
                                  .charAt(0)
                                  .toUpperCase()}
                              </span>
                            )}
                          </div>

                          <div>
                            <p className="text-[8px] font-extrabold uppercase tracking-[0.12em] text-[#92959b] dark:text-[#a9acb6]">
                              Passenger
                            </p>

                            <p className="mt-1 text-[15px] font-semibold">
                              {ride.full_name ||
                                ride.passenger_name ||
                                "Passenger"}
                            </p>
                            <div className="mt-2">
                          <RouteXChat
                            bookingId={ride.id}
                            role="driver"
                            apiUrl={API_URL}
                            token={typeof window !== "undefined" ? localStorage.getItem("driverToken") || "" : ""}
                          />
                        </div>
{(ride.passenger_phone || ride.phone) && (
                              <p className="mt-0.5 text-[9px] font-bold text-[#8b8e95] dark:text-[#a9acb6]">
                                {ride.passenger_phone || ride.phone}
                              </p>
                            )}
                          </div>
                        </div>

                        <span className="rounded-full bg-[#263750] px-3 py-1.5 text-[8px] font-semibold text-white">
                          Accepted
                        </span>
                      </div>

                      <RouteBox
                        pickup={ride.pickup_address}
                        destination={ride.dropoff_address}
                        stops={ride.intermediate_stops}
                      />

                      <div className="mt-4 flex items-start justify-between">
                        <div>
                          <p className="text-[7px] font-extrabold uppercase tracking-[0.1em] text-[#92959b] dark:text-[#a9acb6]">
                            Full fare
                          </p>

                          <p className="mt-0.5 text-[22px] font-semibold tracking-tight">
                            R{Number(ride.fare_amount || 0).toFixed(0)}
                          </p>
                            <RouteXCapacityLabel ride={ride} />

                          {Number(ride.discount_amount || 0) > 0 && (
                            <div className="mt-1">
                              <p className="text-[9px] font-semibold text-[#ed704d]">
                                Passenger pays R
                                {Number(
                                  ride.passenger_amount ?? Math.max(0, Number(ride.fare_amount || 0) - Number(ride.discount_amount || 0)),
                                ).toFixed(0)}
                              </p>

                              <p className="mt-0.5 text-[8px] font-semibold text-[#92959b] dark:text-[#a9acb6]">
                                RouteX reimbursement R
                                {Number(ride.discount_amount).toFixed(0)}
                              </p>
                            </div>
                          )}
                        </div>

                        <p className="text-[8px] font-semibold text-[#ed704d]">
                          BK-{ride.id.toString().padStart(4, "0")}
                        </p>
                      </div>

                        <div className="mt-3 space-y-2">
                          {!ride.driver_arrived_at && (
  <p className="mb-2 text-center text-[10px] text-[#92959b]">
    {!driverLocation ||
    Date.now() - driverLocation.updatedAt > 60000
      ? "Waiting for GPS"
      : ride.pickup_lat == null || ride.pickup_lng == null
        ? "Pickup location unavailable"
        : (() => {
            const metres = distanceToPickupMetres(
              driverLocation.lat,
              driverLocation.lng,
              Number(ride.pickup_lat),
              Number(ride.pickup_lng)
            );

            return metres <= 150
              ? "Within pickup range - arrival available"
              : Math.round(metres) + " m from pickup";
          })()}
  </p>
)}
                          {ride.driver_arrived_at ? (
                            <div className="rounded-[14px] bg-green-100 px-4 py-3 text-center text-[11px] font-semibold text-green-800">
                              Arrival Confirmed
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={arrivingId !== null}
                              onClick={() => markDriverArrived(ride.id)}
                              className="w-full rounded-[14px] bg-[#ed704d] px-4 py-3 text-[11px] font-semibold text-white transition active:scale-[0.985] disabled:opacity-50"
                            >
                              {arrivingId === ride.id
                                ? "Confirming arrival..."
                                : "I've Arrived"}
                            </button>
                          )}

                          {ride.passenger_coming_at && (
                            <div
                              role="status"
                              className="rounded-[14px] bg-green-100 px-4 py-3 text-center text-[11px] font-semibold text-green-800"
                            >
                              Passenger is coming
                            </div>
                          )}
                        </div>
                      <div className="mt-4 grid grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            if (ride.pickup_lat && ride.pickup_lng) {
                              window.open(
                                `https://www.google.com/maps/dir/?api=1&destination=${ride.pickup_lat},${ride.pickup_lng}`,
                                "_blank",
                              );
                            }
                          }}
className="flex min-h-[52px] items-center justify-center gap-3 rounded-[18px] bg-[#e9edf5] px-3 py-3 text-[13px] font-semibold text-[#263750] shadow-[5px_5px_12px_#cbd2df,-5px_-5px_12px_#ffffff] dark:bg-[#242b39] dark:text-white dark:shadow-[5px_5px_12px_#171c26,-5px_-5px_12px_#343d4c] transition active:scale-[0.98] disabled:opacity-50"
                        >
<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2L22 22L12 16L2 22Z"/></svg><span>Navigate</span>
                        </button>

                        <button
                          type="button"
                          disabled={startingId === ride.id}
                          onClick={() => startRide(ride.id)}
className="flex min-h-[52px] items-center justify-center rounded-[18px] bg-[#263750] px-3 py-3 text-[13px] font-semibold text-white shadow-[5px_5px_12px_rgba(31,45,72,0.22),-4px_-4px_10px_rgba(255,255,255,0.65)] dark:shadow-[5px_5px_12px_#171c26,-4px_-4px_10px_#343d4c] transition active:scale-[0.98] disabled:opacity-50"
                        >
                          {startingId === ride.id
                            ? "Starting..."
                            : "Start ride"}
                        </button>
                      </div>
<button
  type="button"
  disabled={cancellingAcceptedId !== null || startingId === ride.id}
  onClick={() => cancelAcceptedRide(ride.id)}
className="mt-3 w-full rounded-xl py-2 text-[12px] font-medium text-[#69788d] dark:text-slate-400 hover:text-red-600 disabled:opacity-50"
>
  {cancellingAcceptedId === ride.id ? "Cancelling..." : "Cancel ride"}
</button>
                    </div>
                  ))}
              </div>
            </section>
          )}

          {/* ACCEPTED SCHEDULED RIDES */}
          {acceptedTrips.filter((ride) => ride.ride_type === "scheduled")
            .length > 0 && (
            <section className="mt-7">
              <p className="text-[8px] font-extrabold uppercase tracking-[0.15em] text-[#ed704d]">
                Your upcoming pickup
              </p>
              <h3 className="mt-1 text-[19px] font-semibold tracking-[-0.035em]">
                Accepted scheduled ride
              </h3>

              <div className="mt-4 space-y-4">
                {acceptedTrips
                  .filter((ride) => ride.ride_type === "scheduled")
                  .map((ride) => {
                    const pickupMs = new Date(
                      ride.scheduled_pickup_at,
                    ).getTime();
                    const navigateOpensMs = 0;

                    const canNavigate =
                      Number.isFinite(pickupMs) && nowMs >= navigateOpensMs;

                    const canStart =
                      Number.isFinite(pickupMs) && nowMs >= pickupMs;

                    return (
                      <div
                        key={ride.id}
                        className="rounded-[24px] bg-[#e9edf5] dark:bg-[#242b39] p-4 shadow-[8px_8px_20px_rgba(31,45,72,0.11),-7px_-7px_18px_rgba(255,255,255,0.95)] dark:shadow-[7px_7px_18px_rgba(0,0,0,0.08),-7px_-7px_18px_rgba(48,51,61,0.85)]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#e9edf5] dark:bg-[#242b39] shadow-[inset_3px_3px_6px_#c5c7cc,inset_-3px_-3px_6px_#ffffff] dark:shadow-[inset_3px_3px_8px_#101116,inset_-3px_-3px_8px_#30333d]">
                              {ride.passenger_profile_image ? (
                                <img
                                  src={ride.passenger_profile_image}
                                  alt={
                                    ride.passenger_name ||
                                    ride.full_name ||
                                    "Passenger"
                                  }
                                  className="h-full w-full object-cover"
                                  onError={(e) => {
                                    e.currentTarget.style.display = "none";
                                  }}
                                />
                              ) : (
                                <span className="text-[15px] font-semibold text-[#ed704d]">
                                  {(
                                    ride.passenger_name ||
                                    ride.full_name ||
                                    "P"
                                  )
                                    .charAt(0)
                                    .toUpperCase()}
                                </span>
                              )}
                            </div>

                            <div className="min-w-0">
                              <p className="text-[8px] font-extrabold uppercase tracking-[0.12em] text-[#92959b] dark:text-[#a9acb6]">
                                Passenger
                              </p>
                              <p className="mt-1 truncate text-[15px] font-semibold">
                                {ride.passenger_name ||
                                  ride.full_name ||
                                  "Passenger"}
                              </p>
                              <div className="mt-2">
                          <RouteXChat
                            bookingId={ride.id}
                            role="driver"
                            apiUrl={API_URL}
                            token={typeof window !== "undefined" ? localStorage.getItem("driverToken") || "" : ""}
                          />
                        </div>
{ride.passenger_phone && (
                                <div className="mt-1 flex items-center gap-2">
                                  <p className="text-[9px] font-bold text-[#8b8e95] dark:text-[#a9acb6]">
                                    {ride.passenger_phone}
                                  </p>

                                  <a
                                    href={`tel:${ride.passenger_phone}`}
                                    className="rounded-full bg-[#263750] px-2.5 py-1 text-[8px] font-semibold text-white"
                                  >
                                    Call
                                  </a>
                                </div>
                              )}
                            </div>
                          </div>

                          <span className="shrink-0 rounded-full bg-[#263750] px-3 py-1.5 text-[8px] font-semibold text-white">
                            Accepted
                          </span>
                        </div>

                        <div className="mt-4 rounded-[16px] bg-[#e9edf5] dark:bg-[#242b39] px-4 py-3 shadow-[inset_3px_3px_7px_#c7c9ce,inset_-3px_-3px_7px_#ffffff] dark:shadow-[inset_3px_3px_8px_#101116,inset_-3px_-3px_8px_#30333d]">
                          <p className="text-[7px] font-extrabold uppercase tracking-[0.12em] text-[#92959b] dark:text-[#a9acb6]">
                            Scheduled pickup
                          </p>
                          <p className="mt-1 text-[15px] font-semibold">
                            {formatRideDate(ride.scheduled_pickup_at)} ·{" "}
                            {formatRideTime(ride.scheduled_pickup_at)}
                          </p>
                        </div>

                        <RouteBox
                          pickup={ride.pickup_address}
                          destination={ride.dropoff_address}
                        stops={ride.intermediate_stops}
                        />

                        <div className="mt-4 flex items-center justify-between">
                          <div>
                            <p className="text-[7px] font-extrabold uppercase tracking-[0.1em] text-[#92959b] dark:text-[#a9acb6]">
                              Full fare
                            </p>
                            <p className="mt-0.5 text-[22px] font-semibold tracking-tight">
                              R{Number(ride.fare_amount || 0).toFixed(0)}
                            </p>
                            <RouteXCapacityLabel ride={ride} />

                            {Number(ride.discount_amount || 0) > 0 && (
                              <div className="mt-1">
                                <p className="text-[9px] font-semibold text-[#ed704d]">
                                  Passenger pays R
                                  {Number(
                                    ride.passenger_amount ??
                                    Math.max(
                                      0,
                                      Number(ride.fare_amount || 0) -
                                      Number(ride.discount_amount || 0)
                                    )
                                  ).toFixed(0)}
                                </p>

                                <p className="mt-0.5 text-[8px] font-semibold text-[#92959b] dark:text-[#a9acb6]">
                                  RouteX reimbursement R
                                  {Number(ride.discount_amount).toFixed(0)}
                                </p>
                              </div>
                            )}
                          </div>
                          <p className="text-[8px] font-semibold text-[#ed704d]">
                            BK-{ride.id.toString().padStart(4, "0")}
                          </p>
                        </div>

                        <div className="mt-3 space-y-2">
                          {!ride.driver_arrived_at && (
  <p className="mb-2 text-center text-[10px] text-[#92959b]">
    {!driverLocation ||
    Date.now() - driverLocation.updatedAt > 60000
      ? "Waiting for GPS"
      : ride.pickup_lat == null || ride.pickup_lng == null
        ? "Pickup location unavailable"
        : (() => {
            const metres = distanceToPickupMetres(
              driverLocation.lat,
              driverLocation.lng,
              Number(ride.pickup_lat),
              Number(ride.pickup_lng)
            );

            return metres <= 150
              ? "Within pickup range - arrival available"
              : Math.round(metres) + " m from pickup";
          })()}
  </p>
)}
                          {ride.driver_arrived_at ? (
                            <div className="rounded-[14px] bg-green-100 px-4 py-3 text-center text-[11px] font-semibold text-green-800">
                              Arrival Confirmed
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={arrivingId !== null}
                              onClick={() => markDriverArrived(ride.id)}
                              className="w-full rounded-[14px] bg-[#ed704d] px-4 py-3 text-[11px] font-semibold text-white transition active:scale-[0.985] disabled:opacity-50"
                            >
                              {arrivingId === ride.id
                                ? "Confirming arrival..."
                                : "I've Arrived"}
                            </button>
                          )}

                          {ride.passenger_coming_at && (
                            <div
                              role="status"
                              className="rounded-[14px] bg-green-100 px-4 py-3 text-center text-[11px] font-semibold text-green-800"
                            >
                              Passenger is coming
                            </div>
                          )}
                        </div>
                        <div className="mt-4 grid grid-cols-2 gap-3">
                          <button
                            type="button"
                            disabled={!canNavigate}
                            onClick={() => {
                              if (!canNavigate) return;

                              if (ride.pickup_lat && ride.pickup_lng) {
                                window.open(
                                  `https://www.google.com/maps/dir/?api=1&destination=${ride.pickup_lat},${ride.pickup_lng}`,
                                  "_blank",
                                );
                              }
                            }}
className="flex min-h-[52px] items-center justify-center gap-3 rounded-[18px] bg-[#e9edf5] px-3 py-3 text-[13px] font-semibold text-[#263750] shadow-[5px_5px_12px_#cbd2df,-5px_-5px_12px_#ffffff] dark:bg-[#242b39] dark:text-white dark:shadow-[5px_5px_12px_#171c26,-5px_-5px_12px_#343d4c] transition active:scale-[0.98] disabled:opacity-50"




                          >
<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2L22 22L12 16L2 22Z"/></svg>{canNavigate
? "Navigate"
                              : `Navigate at ${formatRideTime(
                                  new Date(navigateOpensMs).toISOString(),
                                )}`}
                          </button>

                          <button
                            type="button"
                            disabled={!canStart || startingId === ride.id}
                            onClick={() => startRide(ride.id)}
className="flex min-h-[52px] items-center justify-center rounded-[18px] bg-[#263750] px-3 py-3 text-[13px] font-semibold text-white shadow-[5px_5px_12px_rgba(31,45,72,0.22),-4px_-4px_10px_rgba(255,255,255,0.65)] dark:shadow-[5px_5px_12px_#171c26,-4px_-4px_10px_#343d4c] transition active:scale-[0.98] disabled:opacity-50"




                          >
                            {startingId === ride.id
                              ? "Starting..."
                              : canStart
                                ? "Start ride"
                                : `Start at ${formatRideTime(ride.scheduled_pickup_at)}`}
                          </button>
                        </div>
<button
  type="button"
  disabled={cancellingAcceptedId !== null || startingId === ride.id}
  onClick={() => cancelAcceptedRide(ride.id)}
className="mt-3 w-full rounded-xl py-2 text-[12px] font-medium text-[#69788d] dark:text-slate-400 hover:text-red-600 disabled:opacity-50"
>
  {cancellingAcceptedId === ride.id ? "Cancelling..." : "Cancel ride"}
</button>

                        <p className="mt-3 text-center text-[8px] font-semibold text-[#92959b] dark:text-[#a9acb6]">
                          {!canNavigate
                            ? `Navigation unlocks 15 minutes before pickup at ${formatRideTime(
                                new Date(navigateOpensMs).toISOString(),
                              )}.`
                            : !canStart
                              ? `Navigation is available. Start ride unlocks at ${formatRideTime(
                                  ride.scheduled_pickup_at,
                                )}.`
                              : "Passenger pickup time has arrived. You can start the ride."}
                        </p>
                      </div>
                    );
                  })}
              </div>
            </section>
          )}

          {/* IN PROGRESS RIDES */}
          {inProgressTrips.length > 0 && (
            <section className="mt-7">
              <p className="text-[8px] font-extrabold uppercase tracking-[0.15em] text-[#ed704d]">
                Active trip
              </p>
              <h3 className="mt-1 text-[19px] font-semibold tracking-[-0.035em]">
                Trip in progress
              </h3>

              <div className="mt-4 space-y-4">
                {inProgressTrips.map((ride) => (
                  <div
                    key={ride.id}
                    className="rounded-[24px] bg-[#e9edf5] dark:bg-[#242b39] p-4 shadow-[8px_8px_20px_rgba(31,45,72,0.11),-7px_-7px_18px_rgba(255,255,255,0.95)] dark:shadow-[7px_7px_18px_rgba(0,0,0,0.08),-7px_-7px_18px_rgba(48,51,61,0.85)]"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#e9edf5] dark:bg-[#242b39] shadow-[inset_3px_3px_6px_#c5c7cc,inset_-3px_-3px_6px_#ffffff] dark:shadow-[inset_3px_3px_8px_#101116,inset_-3px_-3px_8px_#30333d]">
                          {ride.passenger_profile_image ? (
                            <img
                              src={ride.passenger_profile_image}
                              alt={
                                ride.full_name ||
                                ride.passenger_name ||
                                "Passenger"
                              }
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <span className="text-[15px] font-semibold text-[#ed704d]">
                              {(ride.full_name || ride.passenger_name || "P")
                                .charAt(0)
                                .toUpperCase()}
                            </span>
                          )}
                        </div>

                        <div>
                          <p className="text-[8px] font-extrabold uppercase tracking-[0.12em] text-[#92959b] dark:text-[#a9acb6]">
                            Passenger
                          </p>

                          <p className="mt-1 text-[15px] font-semibold">
                            {ride.full_name ||
                              ride.passenger_name ||
                              "Passenger"}
                          </p>
                          <div className="mt-2">
                          <RouteXChat
                            bookingId={ride.id}
                            role="driver"
                            apiUrl={API_URL}
                            token={typeof window !== "undefined" ? localStorage.getItem("driverToken") || "" : ""}
                          />
                        </div>
{(ride.passenger_phone || ride.phone) && (
                            <p className="mt-0.5 text-[9px] font-bold text-[#8b8e95] dark:text-[#a9acb6]">
                              {ride.passenger_phone || ride.phone}
                            </p>
                          )}
                        </div>
                      </div>

                      <span className="rounded-full bg-[#ed704d] px-3 py-1.5 text-[8px] font-semibold text-white">
                        In Progress
                      </span>
                    </div>

                    <RouteBox
                      pickup={ride.pickup_address}
                      destination={ride.dropoff_address}
                        stops={ride.intermediate_stops}
                    />

                    <div className="mt-4 flex items-start justify-between">
                      <div>
                        <p className="text-[7px] font-extrabold uppercase tracking-[0.1em] text-[#92959b] dark:text-[#a9acb6]">
                          Full fare
                        </p>

                        <p className="mt-0.5 text-[22px] font-semibold tracking-tight">
                          R{Number(ride.fare_amount || 0).toFixed(0)}
                        </p>
                            <RouteXCapacityLabel ride={ride} />

                        {Number(ride.discount_amount || 0) > 0 && (
                          <div className="mt-1">
                            <p className="text-[9px] font-semibold text-[#ed704d]">
                              Passenger pays R
                              {Number(
                                ride.passenger_amount ?? Math.max(0, Number(ride.fare_amount || 0) - Number(ride.discount_amount || 0)),
                              ).toFixed(0)}
                            </p>

                            <p className="mt-0.5 text-[8px] font-semibold text-[#92959b] dark:text-[#a9acb6]">
                              RouteX reimbursement R
                              {Number(ride.discount_amount).toFixed(0)}
                            </p>
                          </div>
                        )}
                      </div>

                      <p className="text-[8px] font-semibold text-[#ed704d]">
                        BK-{ride.id.toString().padStart(4, "0")}
                      </p>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => navigateRideLeg(ride)}
className="flex min-h-[52px] items-center justify-center gap-3 rounded-[18px] bg-[#e9edf5] px-3 py-3 text-[13px] font-semibold text-[#263750] shadow-[5px_5px_12px_#cbd2df,-5px_-5px_12px_#ffffff] dark:bg-[#242b39] dark:text-white dark:shadow-[5px_5px_12px_#171c26,-5px_-5px_12px_#343d4c] transition active:scale-[0.98] disabled:opacity-50"
                      >
<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2L22 22L12 16L2 22Z"/></svg><span>{nextRideStop(ride) ? `Navigate to stop ${nextRideStop(ride).stop_order}` : "Navigate"}</span>
                      </button>

                      <button
                        type="button"
                        disabled={completingId === ride.id || stopBusyId !== null}
                        onClick={() => nextRideStop(ride) ? progressRideStop(ride) : completeRide(ride.id)}
                        className="flex min-h-[52px] items-center justify-center rounded-[18px] bg-[#263750] px-3 py-3 text-[13px] font-semibold text-white shadow-[5px_5px_12px_rgba(31,45,72,0.22),-4px_-4px_10px_rgba(255,255,255,0.65)] dark:shadow-[5px_5px_12px_#171c26,-4px_-4px_10px_#343d4c] transition active:scale-[0.98] disabled:opacity-50"
                      >
                        {stopBusyId === ride.id
  ? "Updating..."
  : completingId === ride.id
    ? "Completing..."
    : nextRideStop(ride)
      ? nextRideStop(ride).arrived_at
        ? "Depart stop"
        : "Arrived at stop"
      : "Complete ride"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* LIVE REQUEST AREA */}
          <section className="mt-7">
            <p className="text-[9px] font-extrabold uppercase tracking-[0.15em] text-[#92959b] dark:text-[#a9acb6]">
              Live requests
            </p>
            <h3 className="mt-1 text-[19px] font-semibold tracking-[-0.035em]">
              Rides available now
            </h3>

            {liveRequests.filter((ride) => ride.ride_type !== "scheduled")
              .length === 0 ? (
              <div className="mt-4 rounded-[24px] bg-[#e9edf5] dark:bg-[#242b39] p-5 text-center shadow-[inset_4px_4px_9px_#c5c7cc,inset_-4px_-4px_9px_#ffffff] dark:shadow-[inset_3px_3px_8px_#101116,inset_-3px_-3px_8px_#30333d]">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[17px] text-[#ff6846]">
                  <RadarIcon />
                </div>
                <p className="mt-3 text-[10px] font-semibold">
                  {status === "available"
                    ? "Looking for rides"
                    : "You're offline"}
                </p>
                <p className="mt-1 text-[8px] font-semibold text-[#96999f] dark:text-[#a9acb6]">
                  {status === "available"
                    ? "New Ride Now requests will appear here."
                    : "Go online when you're ready to receive live requests."}
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {liveRequests
                  .filter((ride) => ride.ride_type !== "scheduled")
                  .map((ride) => (
                    <div
                      key={ride.id}
                      className="rounded-[24px] bg-[#e9edf5] dark:bg-[#242b39] p-4 shadow-[8px_8px_20px_rgba(31,45,72,0.11),-7px_-7px_18px_rgba(255,255,255,0.95)] dark:shadow-[7px_7px_18px_rgba(0,0,0,0.08),-7px_-7px_18px_rgba(48,51,61,0.85)]"
                    >
                      <PassengerInfo ride={ride} />
<div className="mt-3 rounded-[16px] bg-[#263750] p-3 text-white text-xs">
                        <div className="grid grid-cols-2 gap-3">
                          <div><p className="text-white/70">Pickup from current location</p><strong>{ride.pickup_distance_km == null ? "Unavailable" : `${ride.pickup_distance_km} km`}</strong></div>
                          <div><p className="text-white/70">Passenger journey</p><strong>{ride.distance_km == null ? "Unavailable" : `${ride.distance_km} km`}</strong></div>
                        </div>
                        <p className="mt-2">Total driving distance: {ride.total_distance_km == null ? "Unavailable" : `${ride.total_distance_km} km`}</p>
                        {Number(ride.pickup_allowance_max || 0) > 0 && <p className="mt-2">{ride.estimated_pickup_allowance == null ? "Pickup allowance unavailable" : !ride.pickup_allowance_within_cap ? "Pickup exceeds passenger approval" : `Estimated allowance R${ride.estimated_pickup_allowance} | Total R${Number(ride.fare_amount) + Number(ride.estimated_pickup_allowance)}`}</p>}
                      </div>

                      <div className="mt-4 flex items-start justify-between gap-4">
                        <p className="text-[10px] font-semibold">Ride Now</p>

                        <div className="text-right">
                          <p className="text-[7px] font-extrabold uppercase tracking-[0.1em] text-[#92959b] dark:text-[#a9acb6]">
                            Full fare
                          </p>

                          <p className="mt-0.5 text-[22px] font-semibold tracking-tight">
                            R{Number(ride.fare_amount || 0).toFixed(0)}
                          </p>
                            <RouteXCapacityLabel ride={ride} />

                          {Number(ride.discount_amount || 0) > 0 && (
                            <div className="mt-1">
                              <p className="text-[9px] font-semibold text-[#ff6846]">
                                Passenger pays R
                                {Number(
                                  ride.passenger_amount ?? Math.max(0, Number(ride.fare_amount || 0) - Number(ride.discount_amount || 0)),
                                ).toFixed(0)}
                              </p>

                              <p className="mt-0.5 text-[8px] font-semibold text-[#92959b] dark:text-[#a9acb6]">
                                RouteX reimbursement R
                                {Number(ride.discount_amount).toFixed(0)}
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                      <RouteBox
                        pickup={ride.pickup_address}
                        destination={ride.dropoff_address}
                        stops={ride.intermediate_stops}
                      />
                      <button
                        type="button"
                        disabled={
                          status !== "available" || acceptingId === ride.id
                        }
                        onClick={() => acceptRide(ride)}
                        className="mt-3 w-full rounded-[14px] bg-[#263750] shadow-[4px_4px_10px_rgba(31,45,72,0.22),-3px_-3px_8px_rgba(255,255,255,0.55)] dark:shadow-[4px_4px_10px_#151922,-3px_-3px_8px_#343d4c] transition active:scale-[0.98] min-h-[48px] px-3 py-3 text-[12px] font-semibold text-white disabled:opacity-40"
                      >
                        {acceptingId === ride.id
                          ? "Accepting..."
                          : "Accept ride"}
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </section>

          {/* REVIEWS */}
          <section className="mt-9">
            <div className="flex items-end justify-between">
              <div>
                <p className="text-[9px] font-extrabold uppercase tracking-[0.13em] text-[#92959b] dark:text-[#a9acb6]">
                  Feedback
                </p>
                <p className="mt-1 text-[12px] font-semibold">Passenger reviews</p>
              </div>
              <span className="text-[9px] font-bold text-[#92959b] dark:text-[#a9acb6]">
                {driverRating.review_count}{" "}
                {driverRating.review_count === 1 ? "review" : "reviews"}
              </span>
            </div>

            {driverReviews.length === 0 ? (
              <div className="mt-4 rounded-[18px] bg-[#e9edf4] dark:bg-[#1c1e24] px-4 py-4 text-center shadow-[inset_3px_3px_7px_#c5c7cc,inset_-3px_-3px_7px_#ffffff] dark:shadow-[inset_3px_3px_8px_#101116,inset_-3px_-3px_8px_#30333d]">
                <p className="text-[9px] font-semibold text-[#96999f] dark:text-[#a9acb6]">
                  No passenger reviews yet.
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {driverReviews.slice(0, 5).map((review: any) => (
                  <div
                    key={review.id}
                    className="rounded-[18px] bg-[#e9edf4] dark:bg-[#1c1e24] px-4 py-4 shadow-[3px_3px_8px_#c5c7cc,-3px_-3px_8px_#ffffff] dark:shadow-[7px_7px_16px_#101116,-7px_-7px_16px_#30333d]"
                  >
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] font-semibold">
                        {review.passenger_name || "Passenger"}
                      </p>
                      <p className="text-[9px] font-semibold text-[#ff6846]">
                        {Number(review.rating || 0).toFixed(1)} ★
                      </p>
                    </div>
                    {review.review_text && (
                      <p className="mt-2 text-[9px] font-semibold leading-4 text-[#85888f] dark:text-[#b2b5bf]">
                        {review.review_text}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {cancellationNotifications.length > 0 && (
    <div className="fixed inset-0 z-[10070] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cancellation-notification-title"
        className="max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-2xl border border-white/10 bg-[#202e43] p-5 text-white shadow-2xl"
      >
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#354761]">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              className="h-6 w-6"
              aria-hidden="true"
            >
              <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/>
              <path d="M10 21h4"/>
            </svg>
          </div>

          <div className="min-w-0 flex-1">
            <h2
              id="cancellation-notification-title"
              className="text-base font-bold"
            >
              Ride cancelled
            </h2>
            <p className="mt-1 text-xs text-[#b8c7db]">
              Passenger cancellation
            </p>
          </div>

          <span className="grid h-6 min-w-6 place-items-center rounded-full bg-[#dc2626] px-1 text-xs font-bold">
            {cancellationNotifications.length}
          </span>
        </div>

        <div className="mt-4 rounded-xl bg-[#2c3b51] p-4">
          <p className="text-[10px] font-bold uppercase tracking-widest text-[#b8c7db]">
            Cancellation details
          </p>

          <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed">
            {cancellationNotifications[0].message}
          </p>
        </div>

        <p className="mt-3 text-xs text-[#b8c7db]">
          This booking is no longer active.
        </p>

        {cancellationNotificationError && (
          <p role="alert" className="mt-3 text-xs text-red-300">
            {cancellationNotificationError}
          </p>
        )}

        <button
          type="button"
          disabled={acknowledgingCancellation}
          onClick={() => acknowledgeCancellation(
            cancellationNotifications[0].id
          )}
          className="mt-5 w-full rounded-xl bg-white px-4 py-3 text-xs font-bold text-[#202e43] disabled:opacity-50"
        >
          {acknowledgingCancellation
            ? "Acknowledging..."
            : "Acknowledge"}
        </button>
      </div>
    </div>
  )}

  {appPopup && (
            <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/35 px-5 pb-6 sm:items-center sm:pb-0">
              <div className="w-full max-w-sm rounded-[26px] bg-[#e9edf4] dark:bg-[#1c1e24] p-5 shadow-[10px_10px_28px_rgba(0,0,0,0.22),-6px_-6px_18px_rgba(255,255,255,0.75)]">
                <div className="flex items-start gap-3">
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] ${
                      appPopup.tone === "error"
                        ? "bg-[#ff6846] text-white"
                        : "bg-[#17191f] dark:bg-[#30333d] text-white"
                    }`}
                  >
                    <span className="text-[18px] font-semibold">!</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold text-[#17191f] dark:text-[#f5f6f8]">
                      {appPopup.title}
                    </p>
                    <p className="mt-1 text-[10px] font-semibold leading-5 text-[#7c7f86] dark:text-[#b2b5bf]">
                      {appPopup.message}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setAppPopup(null)}
                  className="mt-5 w-full rounded-[16px] bg-[#17191f] dark:bg-[#30333d] px-4 py-3.5 text-[11px] font-semibold text-white active:scale-[0.985]"
                >
                  OK
                </button>
              </div>
            </div>
          )}

          {driverSidebar !== null && (
            <div className="fixed inset-0 z-[90]">
              <button type="button" aria-label="Close sidebar" onClick={() => setDriverSidebar(null)} className="absolute inset-0 w-full bg-black/45" />
              <aside role="dialog" aria-modal="true" aria-label="Driver navigation" className="absolute left-0 top-0 h-full w-[78vw] max-w-[300px] overflow-y-auto bg-[#e9edf4] dark:bg-[#1c1e24] px-5 pb-10 pt-6 shadow-[10px_0_30px_rgba(0,0,0,0.25)] animate-[slideIn_220ms_ease-out]">
                <div className="flex items-center justify-between"><span className="text-xl font-semibold tracking-widest">ROUTE<span className="text-[#ff6846]">X</span></span><button type="button" onClick={() => setDriverSidebar(null)} aria-label="Close menu" className="rounded-xl p-2 text-xl">✕</button></div>
                <nav className="mt-8 space-y-2" aria-label="Driver menu">
                  {([ ["dashboard", "Dashboard", "⌂"], ["earnings", "My earnings", "◷"], ["trips", "Completed rides", "↶"], ["deliveries", "Completed deliveries", "▣"], ["profile", "My profile", "♙"], ["membership", "Membership & Payments", "R"] ] as const).map(([key,label]) => (
                    <button key={key} type="button" onClick={() => {if(key==="membership"){setShowMonthlyOpportunities(false);setDriverSidebar(null);setShowMembershipPage(true);return;}setDriverSidebar(key);if(key==="trips")setShowRecentTrips(true);}} aria-current={driverSidebar===key?"page":undefined} className={`flex w-full items-center gap-4 rounded-[17px] px-4 py-4 text-left text-[14px] font-medium ${driverSidebar===key?"text-[#ed684b] shadow-[inset_4px_4px_9px_#cdd1da,inset_-4px_-4px_9px_#fff] dark:shadow-[inset_4px_4px_9px_#171b22,inset_-4px_-4px_9px_#3c4350]":"text-[#344152] dark:text-[#e8ecf2]"}`}>{key === "dashboard" ? (<svg aria-hidden="true" className="h-6 w-6 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="m3 10 9-7 9 7v11H3z"/><path d="M9 21v-8h6v8"/></svg>) : key === "earnings" ? (<svg aria-hidden="true" className="h-6 w-6 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v18h18"/><path d="m7 14 4-4 4 3 6-7"/></svg>) : key === "trips" ? (<svg aria-hidden="true" className="h-6 w-6 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 3-7"/><path d="M3 3v6h6M12 7v5l3 2"/></svg>) : key === "deliveries" ? (<svg aria-hidden="true" className="h-6 w-6 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M12 5v5m-3 5 2 2 4-4"/></svg>) : key === "profile" ? (<svg aria-hidden="true" className="h-6 w-6 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></svg>) : (<svg aria-hidden="true" className="h-6 w-6 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 10h18m-5 5h2"/></svg>)}{label}</button>
                  ))}
                
                <button type="button"
          onClick={() => {
            setDriverSidebar(null);
            setShowMonthlyOpportunities(true);
            setShowMembershipPage(true);
          }}
          className="flex w-full items-center gap-4 rounded-[17px] px-4 py-4 text-left text-[14px] font-medium text-[#344152] dark:text-[#e8ecf2]">
          <svg aria-hidden="true" className="h-6 w-6 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-14 4h2m3 0h2m3 0h1m-11 3h2m3 0h2"/></svg><span>Monthly Transport Opportunities</span></button>
        
                {driver && [26, 39].includes(Number(driver.id)) && (<a href="/driver-portal/growth-partner" onClick={() => setDriverSidebar(null)} className="mt-3 flex w-full items-center gap-4 rounded-[17px] px-4 py-4 text-left text-[14px] font-medium text-[#344152] dark:text-[#e8ecf2]"><span aria-hidden="true" className="w-7 text-center text-[21px]">◎</span>Growth Partner</a>)}
<a href="https://wa.me/27799132513" target="_blank" rel="noopener noreferrer" className="flex w-full items-center gap-4 rounded-[17px] px-4 py-4 text-left text-[14px] font-medium text-[#344152] dark:text-[#e8ecf2]"><span aria-hidden="true" className="w-7 text-center text-[21px]">✉</span>Support</a>
                
</nav>
{driverSidebar === "dashboard" && <p className="mt-8 text-sm text-[#748198] dark:text-[#b1bccb]">Close the menu to view your driver dashboard.</p>}


        {driverSidebar === "profile" && <div className="mt-7 space-y-3 text-sm"><h3 className="font-semibold">My profile</h3><p>{driver?.full_name || "Driver"}</p><p>{driver?.phone || ""}</p><button type="button" className="rounded-xl bg-[#ff6846] px-4 py-3 text-white" onClick={() => {setDriverSidebar(null);document.getElementById("routex-driver-photo")?.click();}}>Change profile photo</button></div>}
                {driverSidebar === "deliveries" && <div className="mt-7 space-y-4"><h3 className="text-base font-semibold">Completed deliveries</h3>{myDeliveries.filter(d=>d.status==="delivered").length===0?<p className="text-sm text-[#748198]">No completed deliveries yet.</p>:myDeliveries.filter(d=>d.status==="delivered").map(d=><div key={d.id} className="rounded-2xl p-4 shadow-[4px_4px_10px_#c4c6ca,-4px_-4px_10px_#fff] dark:shadow-none"><p className="font-semibold">Delivery PX-{String(d.id).padStart(4,"0")}</p><RouteBox pickup={d.pickup_address} destination={d.dropoff_address}/><p className="mt-2 text-[#ff6846]">R{Number(d.fare_amount||0).toFixed(0)}</p></div>)}</div>}
          {driverSidebar === "earnings" && (<>
          {/* MONTHLY EARNINGS */}
          <section className="mt-9 rounded-[24px] bg-[#e9edf4] dark:bg-[#1c1e24] p-5 shadow-[6px_6px_14px_#c4c6ca,-6px_-6px_14px_#ffffff] dark:shadow-[7px_7px_16px_#101116,-7px_-7px_16px_#30333d]">
            <p className="text-[9px] font-extrabold uppercase tracking-[0.14em] text-[#ff6846]">My earnings</p>
            <h3 className="mt-1 text-[17px] font-semibold">Monthly RouteX earnings</h3>
            {earningsLoading ? (
              <p className="mt-4 text-[11px]">Loading earnings...</p>
            ) : earningsError ? (
              <button type="button" onClick={() => void loadDriverEarnings()} className="mt-4 text-[11px] font-bold text-[#ff6846]">Unable to load earnings. Tap to retry.</button>
            ) : (() => {
              const thisMonth = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Johannesburg", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
              const current = earningsMonths.find((item) => item.month === thisMonth);
              const money = (value: string | number) => `R${Number(value || 0).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
              return (
                <>
                  <p className="mt-4 text-[9px] font-bold text-[#92959b] dark:text-[#a9acb6]">This month · {thisMonth}</p>
                  <p className="mt-1 text-[30px] font-semibold text-[#ff6846]">{money(current?.gross_fares || 0)}</p>
                  <p className="mt-1 text-[10px] font-semibold">{current?.trips || 0} completed trips</p>
                  <p className="mt-2 text-[9px] leading-4 text-[#92959b] dark:text-[#a9acb6]">Gross trip fares, including RouteX-funded promotions. This is not a confirmation of payment received.</p>
                  <button type="button" onClick={() => setShowEarningsHistory((value) => !value)} aria-expanded={showEarningsHistory} className="mt-4 w-full rounded-[14px] bg-[#17191f] dark:bg-[#30333d] px-4 py-3 text-[11px] font-bold text-white">
                    {showEarningsHistory ? "Hide monthly history" : "View monthly history"}
                  </button>
                  {showEarningsHistory && (
                    <div className="mt-3 space-y-2">
                      {earningsMonths.length === 0 ? <p className="text-[10px]">No completed trips recorded yet.</p> : earningsMonths.map((item) => (
                        <div key={item.month} className="flex items-center justify-between rounded-[12px] border border-black/10 dark:border-white/10 p-3">
                          <div><p className="text-[11px] font-bold">{item.month}</p><p className="text-[9px] text-[#92959b] dark:text-[#a9acb6]">{item.trips} trips</p></div>
                          <p className="text-[12px] font-semibold">{money(item.gross_fares)}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
          </section>

          </>)}
          {driverSidebar === "trips" && (<>
          {/* RECENT TRIPS */}
          <section className="mt-9">
            <button
              type="button"
              onClick={() => setShowRecentTrips((current) => !current)}
              className="flex w-full items-center justify-between rounded-[20px] bg-[#e9edf4] dark:bg-[#1c1e24] px-4 py-4 text-left shadow-[4px_4px_9px_#c4c6ca,-4px_-4px_9px_#ffffff] dark:shadow-[7px_7px_16px_#101116,-7px_-7px_16px_#30333d] transition active:scale-[0.99]"
              aria-expanded={showRecentTrips}
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px] text-[#ff6846] shadow-[inset_2px_2px_5px_#c5c7cc,inset_-2px_-2px_5px_#ffffff] dark:shadow-[inset_3px_3px_8px_#101116,inset_-3px_-3px_8px_#30333d]">
                  <HistoryIcon />
                </div>

                <div>
                  <p className="text-[9px] font-extrabold uppercase tracking-[0.13em] text-[#92959b] dark:text-[#a9acb6]">
                    Activity
                  </p>
                  <p className="mt-1 text-[12px] font-semibold">Recent trips</p>
                  <p className="mt-0.5 text-[8px] font-semibold text-[#96999f] dark:text-[#a9acb6]">
                    View your previous RouteX rides
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <span className="flex h-8 min-w-8 items-center justify-center rounded-full bg-[#ff6846] px-2 text-[10px] font-semibold text-white">
                  {completedTrips.length}
                </span>

                <span
                  className={`text-[#92959b] dark:text-[#a9acb6] transition-transform duration-200 ${
                    showRecentTrips ? "rotate-180" : ""
                  }`}
                >
                  <ChevronDownIcon />
                </span>
              </div>
            </button>

            {showRecentTrips && (
              <div className="mt-4 space-y-3">
                {completedTrips.length === 0 ? (
                  <div className="rounded-[18px] bg-[#e9edf4] dark:bg-[#1c1e24] px-4 py-5 text-center shadow-[inset_3px_3px_7px_#c5c7cc,inset_-3px_-3px_7px_#ffffff] dark:shadow-[inset_3px_3px_8px_#101116,inset_-3px_-3px_8px_#30333d]">
                    <p className="text-[9px] font-semibold text-[#96999f] dark:text-[#a9acb6]">
                      No completed trips yet.
                    </p>
                  </div>
                ) : (
                  completedTrips.map((trip) => (
                    <HistoryRide key={`recent-${trip.id}`} trip={trip} />
                  ))
                )}
              </div>
            )}
          </section>

          </>)}
              </aside>
            </div>
          )}

          <footer className="pt-10 text-center">
            <p className="text-[9px] font-semibold text-[#a0a3a9] dark:text-[#a9acb6]">
              RouteX · Driver Portal
            </p>
          </footer>
        </div>
      </main>
    </AuthGuard>
  );
}

/* =====================================================
   UI COMPONENTS
===================================================== */

function PassengerInfo({ ride }: { ride: any }) {
  const name =
    ride?.passenger_name ||
    ride?.full_name ||
    ride?.passenger_full_name ||
    "Passenger";

  const phone =
    ride?.passenger_phone || ride?.phone || ride?.passenger_mobile || "";

  const image =
    ride?.passenger_profile_image ||
    ride?.profile_image ||
    ride?.passenger_photo ||
    "";

  return (
    <div className="flex min-w-0 items-center gap-3">
      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#e9edf4] dark:bg-[#1c1e24] shadow-[inset_3px_3px_6px_#c5c7cc,inset_-3px_-3px_6px_#ffffff] dark:shadow-[inset_3px_3px_8px_#101116,inset_-3px_-3px_8px_#30333d]">
        {image ? (
          <img src={image} alt={name} className="h-full w-full object-cover" />
        ) : (
          <span className="text-[15px] font-semibold text-[#ff6846]">
            {name.charAt(0).toUpperCase()}
          </span>
        )}
      </div>

      <div className="min-w-0">
        <p className="text-[8px] font-extrabold uppercase tracking-[0.12em] text-[#92959b] dark:text-[#a9acb6]">
          Passenger
        </p>
        <p className="mt-1 truncate text-[15px] font-semibold">{name}</p>
        {phone && (
          <p className="mt-0.5 text-[9px] font-bold text-[#8b8e95] dark:text-[#a9acb6]">{phone}</p>
        )}
      </div>
    </div>
  );
}

function compactDriverAddress(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "Address not provided";
  const parts = raw.split(",").map(part => part.trim()).filter(Boolean);
  const upingtonIndex = parts.findIndex(part => /^Upington$/i.test(part));
  if (upingtonIndex > 0) return [...parts.slice(0, Math.min(2, upingtonIndex)), "Upington"].join(", ");
  return parts.filter(part => !/municipality|district|province|south africa|ward|^\d{4,5}$/i.test(part)).slice(0, 3).join(", ") || raw;
}

function RouteBox({
  pickup,
  destination,
  stops = [],
}: {
  pickup: string;
  destination: string;
  stops?: {
    stop_order: number;
    address: string;
    arrived_at?: string | null;
    departed_at?: string | null;
  }[];
}) {
  const orderedStops = Array.isArray(stops)
    ? [...stops].sort((a, b) => a.stop_order - b.stop_order)
    : [];

  return (
    <div className="mt-5 rounded-[20px] bg-[#e9edf5] dark:bg-[#242b39] px-4 py-4 shadow-[6px_6px_14px_#cbd2df,-6px_-6px_14px_#ffffff] dark:shadow-[6px_6px_14px_#171c26,-6px_-6px_14px_#343d4c]">
      <RouteRow
        type="pickup"
        label="Pickup"
        value={compactDriverAddress(pickup)}
      />

      {orderedStops.map((stop) => (
        <div key={stop.stop_order}>
          <div className="ml-[5px] h-5 border-l border-dashed border-[#b6b9bf] dark:border-[#50545f]" />

          <div className="flex items-start gap-3">
            <span className={`-ml-[4px] mt-0.5 flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
              stop.departed_at
                ? "bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-200"
                : "bg-[#ed704d] text-white shadow-[2px_2px_5px_rgba(237,112,77,0.25)]"
            }`}>
              {stop.departed_at ? "✓" : stop.stop_order}
            </span>

            <div className="min-w-0">
              <p className="text-[9px] font-bold uppercase tracking-[0.11em] text-[#9a9da3] dark:text-[#a9acb6]">
                Stop {stop.stop_order}
              </p>

              <p className="mt-1 break-words text-[14px] font-medium leading-5">
                {compactDriverAddress(stop.address) || "Location unavailable"}
              </p>

              {stop.departed_at ? (
                <p className="mt-1 text-[10px] font-medium text-green-700 dark:text-green-300">
                  Completed
                </p>
              ) : stop.arrived_at ? (
                <p className="mt-1 text-[10px] font-medium text-[#c94e2d] dark:text-[#ff9675]">
                  Arrived at stop
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ))}

      <div className="ml-[5px] h-5 border-l border-dashed border-[#b6b9bf] dark:border-[#50545f]" />

      <RouteRow
        type="destination"
        label="Destination"
        value={compactDriverAddress(destination)}
      />
    </div>
  );
}

function RouteRow({
  type,
  label,
  value,
}: {
  type: "pickup" | "destination";
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <span
        className={`mt-1 h-[11px] w-[11px] shrink-0 rounded-full ${
          type === "pickup" ? "border-[3px] border-[#263750] dark:border-[#f0f1f5]" : "rounded-[3px] bg-[#ed704d]"
        }`}
      />
      <div className="min-w-0">
        <p className="text-[9px] font-bold uppercase tracking-[0.11em] text-[#9a9da3] dark:text-[#a9acb6]">
          {label}
        </p>
        <p className="mt-1 break-words text-[14px] font-medium leading-5">
          {value || "Location unavailable"}
        </p>
      </div>
    </div>
  );
}

function HistoryRide({ trip }: { trip: any }) {
  return (
    <div className="flex items-center rounded-[18px] bg-[#e9edf4] dark:bg-[#1c1e24] px-4 py-3.5 shadow-[3px_3px_8px_#c5c7cc,-3px_-3px_8px_#ffffff] dark:shadow-[7px_7px_16px_#101116,-7px_-7px_16px_#30333d]">
      <div className="flex h-9 w-9 items-center justify-center rounded-[12px] text-[#ff6846] shadow-[inset_2px_2px_5px_#c5c7cc,inset_-2px_-2px_5px_#ffffff] dark:shadow-[inset_3px_3px_8px_#101116,inset_-3px_-3px_8px_#30333d]">
        <RideIcon />
      </div>
      <div className="ml-3 min-w-0 flex-1">
        <p className="truncate text-[10px] font-semibold">
          {trip.dropoff_address || "Completed ride"}
        </p>
        <p className="mt-0.5 text-[8px] font-semibold text-[#999ca2] dark:text-[#a9acb6]">
          Completed · BK-{trip.id.toString().padStart(4, "0")}
        </p>
      </div>
      <p className="text-[11px] font-semibold">R{trip.fare_amount}</p>
    </div>
  );
}

/* =====================================================
   ICONS
===================================================== */

function HistoryIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
      <path
        d="M3 12a9 9 0 1 0 3-6.7L3 8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M3 3v5h5M12 7v5l3 2"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronDownIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
      <path
        d="m6 9 6 6 6-6"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CameraIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M14.5 4 16 7h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h3l1.5-3z" />
      <circle cx="12" cy="13" r="3" />
    </svg>
  );
}

function StarIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="#ff6846"
      stroke="#ff6846"
      strokeWidth="2"
    >
      <path d="m12 2 3 6 6.5.9-4.7 4.6 1.1 6.5-5.9-3.1L6.1 20l1.1-6.5-4.7-4.6L9 8Z" />
    </svg>
  );
}

function PowerIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
    >
      <path d="M12 2v10" />
      <path d="M18.4 6.6a9 9 0 1 1-12.8 0" />
    </svg>
  );
}

function RideIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m5 17 1-7 2-4h8l2 4 1 7" />
      <path d="M3 13h18" />
      <circle cx="7" cy="17" r="2" />
      <circle cx="17" cy="17" r="2" />
    </svg>
  );
}

function BellIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
    >
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M10 21h4" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

function NavigationIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m3 11 18-8-8 18-2-8Z" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function RadarIcon() {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <circle cx="12" cy="12" r="2" />
      <path d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8" />
      <path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7" />
    </svg>
  );
}

