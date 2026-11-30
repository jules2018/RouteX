"use strict";

const MAX_STOPS = 3;

function isRouteXMultiStopEnabled() {
  return process.env.ROUTEX_MULTI_STOP_ENABLED === "true";
}

function invalidRoute(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function validateCoordinate(value, limit, label) {
  if (
    (typeof value !== "number" &&
     typeof value !== "string") ||
    String(value).trim() === ""
  ) {
    throw invalidRoute(`Invalid ${label}.`);
  }

  const number = Number(value);

  if (!Number.isFinite(number) ||
      number < -limit || number > limit) {
    throw invalidRoute(`Invalid ${label}.`);
  }

  return number;
}

function normalizeStops(rawStops) {
  if (rawStops === undefined) return [];

  let stops = rawStops;

  if (typeof stops === "string") {
    try {
      stops = JSON.parse(stops);
    } catch {
      throw invalidRoute("Invalid stop information.");
    }
  }

  if (!Array.isArray(stops)) {
    throw invalidRoute("Stops must be an array.");
  }

  if (stops.length > MAX_STOPS) {
    throw invalidRoute("A maximum of three stops is allowed.");
  }

  if (stops.length && !isRouteXMultiStopEnabled()) {
    const error = new Error(
      "RouteX multi-stop rides are not available yet."
    );
    error.statusCode = 503;
    throw error;
  }

  return stops.map((stop, index) => {
    if (!stop || typeof stop !== "object" ||
        Array.isArray(stop)) {
      throw invalidRoute(`Invalid stop ${index + 1}.`);
    }

    const address =
      typeof stop.address === "string"
        ? stop.address.trim()
        : "";

    const area =
      typeof stop.area === "string"
        ? stop.area.trim()
        : "";

    if (!address || address.length > 500 ||
        area.length > 200) {
      throw invalidRoute(
        `Invalid address for stop ${index + 1}.`
      );
    }

    return {
      stop_order: index + 1,
      address,
      area,
      lat: validateCoordinate(
        stop.lat, 90, `stop ${index + 1} latitude`
      ),
      lng: validateCoordinate(
        stop.lng, 180, `stop ${index + 1} longitude`
      )
    };
  });
}

function buildRouteCoordinates(pickup, stops, destination) {
  const points = [pickup, ...stops, destination];

  return points.map(point => {
    const lat = validateCoordinate(
      point.lat, 90, "latitude"
    );
    const lng = validateCoordinate(
      point.lng, 180, "longitude"
    );

    return `${lng},${lat}`;
  }).join(";");
}

function sameStops(first, second) {
  return JSON.stringify(first) === JSON.stringify(second);
}

module.exports = {
  MAX_STOPS,
  isRouteXMultiStopEnabled,
  normalizeStops,
  buildRouteCoordinates,
  sameStops
};