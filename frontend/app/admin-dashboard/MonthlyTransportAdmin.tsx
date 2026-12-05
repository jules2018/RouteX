"use client";

import { useEffect, useState } from "react";
import { API_URL } from "../lib/api";

type DriverApproval = {
  driver_id: number;
  driver_name: string;
  vehicle_type: string;
  passenger_capacity: number | null;
  approval_status: string;
  eligibility_status: string;
  vehicle_capacity_verified: boolean;
  operating_licence_verified: boolean;
  operating_licence_expiry: string | null;
  prdp_verified: boolean;
  prdp_expiry: string | null;
  insurance_verified: boolean;
  insurance_expiry: string | null;
  admin_notes: string | null;
};

type Shift = {
  name: string;
  departure_time: string;
  return_time: string | null;
  return_next_day: boolean;
  operating_days: number[];
};

type Schedule = {
  schedule_type: string;
  shift_schedules: Shift[];
  roster_frequency: string | null;
  departure_time: string;
  return_time: string | null;
  needs_return: boolean;
  operating_days: number[];
};

type Publication = Schedule & {
  id: string;
  transport_type: string;
  pickup_area: string;
  destination: string;
  pickup_display: string | null;
  destination_display: string | null;
  publication_status: string;
  preferred_start_date: string | null;
  passenger_count: number;
  whatsapp_number: string;
  whatsapp_consent: boolean;
  schedule_notes: string | null;
  offer_count: number;
};

type Offer = {
  id: string;
  interest_id: string;
  driver_id: number;
  driver_name: string;
  monthly_fare: string;
  driver_message: string;
  status: string;
  offer_version: string;
  pickup_area: string;
  destination: string;
};

type Assignment = Schedule & {
  id: string;
  driver_name: string;
  agreed_monthly_fare: string;
  start_date: string;
  status: string;
  pickup_area: string;
  destination: string;
  whatsapp_number: string;
  passenger_count: number;
  first_customer_payment_confirmed_at: string | null;
};

const days = ["","Mon","Tue","Wed","Thu","Fri","Sat","Sun"];

const money = (value: string | number) =>
  "R" + Number(value).toLocaleString("en-ZA", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

function ScheduleDisplay({ item }: { item: Schedule }) {
  const patterns = item.schedule_type === "fixed" || !item.schedule_type
    ? [{
        name: "Fixed schedule",
        departure_time: item.departure_time,
        return_time: item.needs_return ? item.return_time : null,
        return_next_day: !!(
          item.needs_return &&
          item.return_time &&
          item.return_time < item.departure_time
        ),
        operating_days: item.operating_days
      }]
    : item.shift_schedules || [];

  return (
    <div className="mta-schedules">
      {item.schedule_type === "rotating" && (
        <p className="mta-small">
          Rotating roster: {item.roster_frequency || "To confirm"}
        </p>
      )}

      {patterns.map((shift,index) => (
        <div className="mta-inset" key={index}>
          <strong>{shift.name}</strong>

          <div className="mta-times">
            <div>
              <small>Pickup</small>
              <b>{shift.departure_time?.slice(0,5)}</b>
            </div>
            <div>
              <small>Return</small>
              <b>{shift.return_time?.slice(0,5) || "One way"}</b>
              {shift.return_next_day && <small>Following day</small>}
            </div>
          </div>

          <div className="mta-days">
            {[1,2,3,4,5,6,7].map(day => (
              <span key={day}
                className={(shift.operating_days || []).includes(day)
                  ? "mta-day active" : "mta-day"}>
                {days[day]}
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function MonthlyTransportAdmin({
  adminKey
}: {
  adminKey: string;
}) {
  const [tab,setTab] = useState("enquiries");
  const [drivers,setDrivers] = useState<DriverApproval[]>([]);
  const [driverSearch,setDriverSearch] = useState("");
  const [driverFilter,setDriverFilter] = useState("all");
  const [driverEdit,setDriverEdit] = useState<DriverApproval | null>(null);
  const [publications,setPublications] = useState<Publication[]>([]);
  const [offers,setOffers] = useState<Offer[]>([]);
  const [assignments,setAssignments] = useState<Assignment[]>([]);

  const [loading,setLoading] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");

  const [editing,setEditing] = useState<Publication | null>(null);
  const [pickup,setPickup] = useState("");
  const [destination,setDestination] = useState("");
  const [verified,setVerified] = useState(false);
  const [publicationStart,setPublicationStart] = useState("");

  const todayParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());

  const datePart = (type: string) =>
    todayParts.find(p => p.type === type)?.value || "";

  const todaySA = `${datePart("year")}-${datePart("month")}-${datePart("day")}`;

  const [selected,setSelected] = useState<Offer | null>(null);
  const [startDate,setStartDate] = useState("");
  const [customerConfirmed,setCustomerConfirmed] = useState(false);
  const [driverConfirmed,setDriverConfirmed] = useState(false);
  const [sharingConsent,setSharingConsent] = useState(false);

  async function request(path: string,body?: object) {
    const response = await fetch(`${API_URL}${path}`,{
      method: body ? "POST" : "GET",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "X-RouteX-Admin-Key": adminKey
      },
      ...(body ? {body:JSON.stringify(body)} : {})
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || "Request unsuccessful.");
    }

    return data;
  }

  async function load() {
    if (!adminKey) return;

    setLoading(true);
    setError("");

    try {
      const [p,o,a,d] = await Promise.all([
        request("/admin/monthly-access/publications"),
        request("/admin/monthly-access/offers"),
        request("/admin/monthly-access/assignments"),
        request("/admin/monthly-access/driver-approvals")
      ]);

      setPublications(p.publications || []);
      setOffers(o.offers || []);
      setAssignments(a.assignments || []);
      setDrivers(d.drivers || []);
    } catch(e) {
      setError(e instanceof Error ? e.message : "Unable to load.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setPublications([]);
    setOffers([]);
    setAssignments([]);
    setDrivers([]);
    setDriverEdit(null);
    setEditing(null);
    setSelected(null);
    void load();
  },[adminKey]);

  function preparePublication(item: Publication) {
    setEditing(item);

    const requested = item.preferred_start_date?.slice(0,10) || "";

    setPublicationStart(
      requested >= todaySA ? requested : ""
    );
    setPickup(item.pickup_display || item.pickup_area || "");
    setDestination(item.destination_display || item.destination || "");
    setVerified(false);
    setNotice("");
    setError("");
  }

  async function approveRequest(item: Parameters<typeof preparePublication>[0]) {
    if (busy) return;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      await request(
        "/admin/monthly-access/publications/" + item.id + "/publish",
        { automatic_approval: true }
      );

      setEditing(null);
      setNotice("Transport request approved and published.");
      await load();

    } catch(e) {
      const message = e instanceof Error
        ? e.message
        : "Unable to approve request.";

      if(message.includes("Manual review required")) {
        preparePublication(item);
      }

      setError(message);

    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    if (
      !editing || !verified || busy ||
      !publicationStart || publicationStart < todaySA
    ) return;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      await request(
        `/admin/monthly-access/publications/${editing.id}/publish`,
        {
          pickup_display: pickup.trim(),
          destination_display: destination.trim(),
          preferred_start_date: publicationStart,
          customer_confirmed: true
        }
      );

      setEditing(null);
      setNotice("Opportunity published successfully.");
      await load();
    } catch(e) {
      setError(e instanceof Error ? e.message : "Unable to publish.");
    } finally {
      setBusy(false);
    }
  }

  async function pause(id: string) {
    if (busy) return;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      await request(
        `/admin/monthly-access/publications/${id}/pause`,{}
      );

      setNotice("Opportunity paused.");
      await load();
    } catch(e) {
      setError(e instanceof Error ? e.message : "Unable to pause.");
    } finally {
      setBusy(false);
    }
  }

  function prepareAcceptance(offer: Offer) {
    setSelected(offer);
    setStartDate("");
    setCustomerConfirmed(false);
    setDriverConfirmed(false);
    setSharingConsent(false);
    setError("");
    setNotice("");
  }

  async function acceptOffer() {
    if (
      !selected || !startDate || busy ||
      !customerConfirmed || !driverConfirmed || !sharingConsent
    ) return;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      await request(
        `/admin/monthly-access/offers/${selected.id}/accept`,
        {
          agreed_monthly_fare: selected.monthly_fare,
          offer_version: selected.offer_version,
          start_date: startDate,
          customer_confirmed: true,
          driver_confirmed: true,
          contact_sharing_consented: true
        }
      );

      setSelected(null);
      setNotice("Customer assignment confirmed.");
      setTab("customers");
      await load();
    } catch(e) {
      setError(e instanceof Error ? e.message : "Unable to confirm.");
    } finally {
      setBusy(false);
    }
  }

  function editDriver(driver: DriverApproval) {
    setDriverEdit({...driver});
    setError("");
    setNotice("");
  }

  function updateDriver(patch: Partial<DriverApproval>) {
    setDriverEdit(old => old ? {...old,...patch} : null);
  }

  async function saveDriverApproval() {
    if (!driverEdit || busy) return;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      await request(
        `/admin/monthly-access/driver-approvals/${driverEdit.driver_id}`,
        {
          status: driverEdit.approval_status,
          vehicle_capacity_verified: driverEdit.vehicle_capacity_verified,
          operating_licence_verified: driverEdit.operating_licence_verified,
          operating_licence_expiry:
            driverEdit.operating_licence_expiry?.slice(0,10) || null,
          prdp_verified: driverEdit.prdp_verified,
          prdp_expiry:
            driverEdit.prdp_expiry?.slice(0,10) || null,
          insurance_verified: driverEdit.insurance_verified,
          insurance_expiry:
            driverEdit.insurance_expiry?.slice(0,10) || null,
          admin_notes: driverEdit.admin_notes || ""
        }
      );

      setDriverEdit(null);
      setNotice("Driver approval record saved.");
      await load();

    } catch(e) {
      setError(e instanceof Error ? e.message : "Unable to save approval.");
    } finally {
      setBusy(false);
    }
  }

  const eligibleDrivers = drivers.filter(
    d => d.eligibility_status === "Eligible"
  );

  const filteredDrivers = drivers.filter(d => {
    const search = driverSearch.trim().toLowerCase();

    const matchesSearch =
      !search ||
      `${d.driver_name} ${d.vehicle_type} ${d.driver_id}`
        .toLowerCase().includes(search);

    const matchesFilter =
      driverFilter === "all" ||
      (driverFilter === "eligible"
        ? d.eligibility_status === "Eligible"
        : driverFilter === "ineligible"
          ? d.eligibility_status !== "Eligible"
          : d.approval_status === driverFilter);

    return matchesSearch && matchesFilter;
  });

  const approvalToday = new Date().toLocaleDateString("en-CA", {
    timeZone: "Africa/Johannesburg"
  });

  const approvalReady = !!driverEdit &&
    Number(driverEdit.passenger_capacity) > 0 &&
    driverEdit.vehicle_capacity_verified &&
    driverEdit.operating_licence_verified &&
    driverEdit.prdp_verified &&
    driverEdit.insurance_verified &&
    [
      driverEdit.operating_licence_expiry,
      driverEdit.prdp_expiry,
      driverEdit.insurance_expiry
    ].every(date => !!date && date.slice(0,10) >= approvalToday);

  const published = publications.filter(
    p => p.publication_status === "published"
  );

  const pendingOffers = offers.filter(o => o.status === "pending");

  const activeAssignments = assignments.filter(
    a => ["confirmed","active","paused"].includes(a.status)
  );

  if (!adminKey) return null;

  return (
    <section className="mta">
      <style>{STYLE}</style>

      <header className="mta-hero">
        <small>ROUTEX MOBILITY / ADMIN</small>
        <h2>Monthly Transport Management</h2>
        <p>Connect customers with local drivers.</p>
        <button className="mta-refresh"
          disabled={loading || busy}
          onClick={() => void load()}>
          {loading ? "Refreshing..." : "Refresh"}
        </button>
      </header>

      <div className="mta-metrics">
        {[
          ["Enquiries",publications.length],
          ["Published",published.length],
          ["Pending offers",pendingOffers.length],
          ["Confirmed customers",activeAssignments.length]
        ].map(([label,value]) => (
          <div className="mta-card mta-metric" key={label}>
            <strong>{value}</strong>
            <small>{label}</small>
          </div>
        ))}
      </div>

      <nav className="mta-tabs">
        {[
          ["enquiries","Enquiries"],
          ["published","Published"],
          ["offers","Driver offers"],
          ["customers","Customers"],
          ["approvals","Driver approvals"]
        ].map(([id,label]) => (
          <button key={id}
            disabled={busy}
            className={tab === id ? "active" : ""}
            onClick={() => {
              setTab(id);
              setDriverEdit(null);
              setEditing(null);
              setSelected(null);
            }}>
            {label}
          </button>
        ))}
      </nav>

      {error && <div className="mta-error" role="alert">{error}</div>}
      {notice && <div className="mta-success" role="status">{notice}</div>}
      {loading && <p className="mta-small">Loading records...</p>}

      {(tab === "enquiries" || tab === "published") && (
        <div className="mta-list">
          {(tab === "published" ? published : publications).map(item => (
            <article className="mta-card mta-request-card" key={item.id}>

              <div className="mta-request-header">
                <div className="mta-heading">
                  <strong>{item.transport_type} transport #{item.id}</strong>
                  <span className="mta-status">
                    {item.publication_status === "draft"
                      ? "Pending approval"
                      : item.publication_status}
                  </span>
                </div>

                <div className="mta-route-horizontal">
                  <div>
                    <small>Pickup</small>
                    <b>{item.pickup_area}</b>
                  </div>

                  <svg width="23" height="23" viewBox="0 0 24 24"
                    fill="none" stroke="#efb09a" strokeWidth="1.7">
                    <path d="M3 12h17m-7-7 7 7-7 7"/>
                  </svg>

                  <div>
                    <small>Destination</small>
                    <b>{item.destination}</b>
                  </div>
                </div>
              </div>

              <div className="mta-request-body">
                <div className="mta-request-details">
                  {[
                    {
                      label:"Start date",
                      value:item.preferred_start_date
                        ? new Date(item.preferred_start_date.slice(0,10)+"T12:00:00").toLocaleDateString("en-ZA",{
                            day:"2-digit",month:"short",year:"numeric"
                          })
                        : "To confirm",
                      path:"M4 6h16v15H4z M8 3v6 M16 3v6 M4 11h16"
                    },
                    {
                      label:"Passengers",
                      value:String(item.passenger_count),
                      path:"M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M5 21v-2a7 7 0 0 1 14 0v2"
                    },
                    {
                      label:"Schedule",
                      value:item.schedule_type==="rotating"
                        ? "Rotating roster"
                        : item.schedule_type==="shift"
                          ? "Shift work"
                          : "Fixed schedule",
                      path:"M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M12 6v6l4 2"
                    },
                    {
                      label:"Travel days",
                      value:(item.operating_days || []).map(d=>days[d]).join(", "),
                      path:"M4 6h16v15H4z M8 3v6 M16 3v6 M4 11h16 M8 15h2 M14 15h2"
                    }
                  ].map(detail=>(
                    <div className="mta-request-detail" key={detail.label}>
                      <span className="mta-raised-icon">
                        <svg width="19" height="19" viewBox="0 0 24 24"
                          fill="none" stroke="currentColor" strokeWidth="1.5"
                          strokeLinecap="round" strokeLinejoin="round">
                          <path d={detail.path}/>
                        </svg>
                      </span>
                      <div>
                        <strong>{detail.label}</strong>
                        <small>{detail.value}</small>
                      </div>
                    </div>
                  ))}
                </div>

                <details className="mta-schedule-toggle">
                  <summary>View travel schedule</summary>
                  <ScheduleDisplay item={item}/>
                </details>



              {item.schedule_notes && (
                <div className="mta-inset">
                  <small>Private schedule requirements</small>
                  <p>{item.schedule_notes}</p>
                </div>
              )}

              <div className="mta-actions">
                {item.whatsapp_consent &&
                  /^27[1-9]\d{8}$/.test(item.whatsapp_number) && (
                  <a className="mta-btn green"
                    href={`https://wa.me/${item.whatsapp_number}`}
                    target="_blank" rel="noopener noreferrer">
                    Contact customer
                  </a>
                )}

                {item.publication_status === "published" ? (
                  <button className="mta-btn"
                    disabled={busy}
                    onClick={() => void pause(item.id)}>
                    Pause opportunity
                  </button>
                ) : item.publication_status !== "closed" && (
                  <button className="mta-btn primary"
                    disabled={busy}
                    onClick={() => void approveRequest(item)}>
                    Approve request
                  </button>
                )}
              </div>

              <p className="mta-small">
                {item.offer_count} pending offer(s)
              </p>

              {editing?.id === item.id && (
                <div className="mta-inset mta-form">
                  <h3>Approve transport request</h3>

                  <label>Confirmed transport start date</label>

                  <input
                    type="date"
                    min={todaySA}
                    value={publicationStart}
                    onChange={e => setPublicationStart(e.target.value)}
                  />

                  {item.preferred_start_date &&
                    item.preferred_start_date.slice(0,10) < todaySA && (
                    <p className="mta-small">
                      The original requested date has passed.
                      Confirm a new date with the customer.
                    </p>
                  )}

                  <label>Public pickup area</label>
                  <input value={pickup}
                    maxLength={120}
                    placeholder="General area only"
                    onChange={e => setPickup(e.target.value)}/>

                  <label>Public destination</label>
                  <input value={destination}
                    maxLength={120}
                    placeholder="General destination only"
                    onChange={e => setDestination(e.target.value)}/>

                  <p className="mta-small">
                    Do not publish names, phone numbers,
                    residential addresses or other identifying details.
                  </p>

                  <label className="mta-check">
                    <input type="checkbox" checked={verified}
                      onChange={e => setVerified(e.target.checked)}/>
                    I confirmed that transport is still required,
                    reviewed the schedule and obtained permission
                    to publish these general requirements.
                  </label>

                  <div className="mta-actions">
                    <button className="mta-btn"
                      disabled={busy}
                      onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                    <button className="mta-btn primary"
                      disabled={!verified || !publicationStart ||
                        publicationStart < todaySA || !pickup.trim() ||
                        !destination.trim() || busy}
                      onClick={() => void publish()}>
                      Approve and publish
                    </button>
                  </div>
                </div>
              )}
            </div>
            </article>
          ))}

          {!loading &&
            (tab === "published" ? published : publications).length === 0 &&
            <p className="mta-small">No enquiries in this section.</p>}
        </div>
      )}

      {tab === "offers" && (
        <div className="mta-list">
          {publications.filter(p =>
            offers.some(o => String(o.interest_id) === String(p.id))
          ).map(item => (
            <article className="mta-card" key={item.id}>

              <h3>{item.pickup_area} to {item.destination}</h3>

              <ScheduleDisplay item={item}/>

              {offers.filter(o =>
                String(o.interest_id) === String(item.id)
              ).map(offer => (
                <div className="mta-inset" key={offer.id}>
                  <div className="mta-heading">
                    <strong>{offer.driver_name}</strong>
                    <span className="mta-price">
                      {money(offer.monthly_fare)}
                    </span>
                  </div>

                  <p className="mta-small">Per month | {offer.status}</p>
                  <p>{offer.driver_message || "No additional message"}</p>

                  {offer.status === "pending" &&
                    item.publication_status === "published" && (
                    <button className="mta-btn primary"
                      disabled={busy}
                      onClick={() => prepareAcceptance(offer)}>
                      Record customer acceptance
                    </button>
                  )}

                  {selected?.id === offer.id && (
                    <div className="mta-form">
                      <h3>Confirm arrangement</h3>
                      <label>Agreed start date</label>
                      <input type="date" value={startDate}
                        onChange={e => setStartDate(e.target.value)}/>

                      <label className="mta-check">
                        <input type="checkbox" checked={customerConfirmed}
                          onChange={e => setCustomerConfirmed(e.target.checked)}/>
                        Customer accepted this exact driver and monthly fare.
                      </label>

                      <label className="mta-check">
                        <input type="checkbox" checked={driverConfirmed}
                          onChange={e => setDriverConfirmed(e.target.checked)}/>
                        Driver confirmed the schedule and start date.
                      </label>

                      <label className="mta-check">
                        <input type="checkbox" checked={sharingConsent}
                          onChange={e => setSharingConsent(e.target.checked)}/>
                        Customer explicitly consented to contact sharing.
                      </label>

                      <div className="mta-actions">
                        <button className="mta-btn"
                          disabled={busy}
                          onClick={() => setSelected(null)}>
                          Cancel
                        </button>

                        <button className="mta-btn primary"
                          disabled={busy || !startDate ||
                            !customerConfirmed ||
                            !driverConfirmed || !sharingConsent}
                          onClick={() => void acceptOffer()}>
                          Confirm assignment
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </article>
          ))}

          {!loading && offers.length === 0 &&
            <p className="mta-small">No driver offers received yet.</p>}
        </div>
      )}

      {tab === "approvals" && (
        <div className="mta-approvals">

          <div className="mta-metrics">
            {[
              ["Registered",drivers.length],
              ["Eligible",eligibleDrivers.length],
              ["Pending",drivers.filter(d => d.approval_status === "pending").length],
              ["Not eligible",drivers.length - eligibleDrivers.length]
            ].map(([label,value]) => (
              <div className="mta-card mta-metric" key={label}>
                <strong>{value}</strong>
                <small>{label}</small>
              </div>
            ))}
          </div>

          <div className="mta-inset mta-form mta-driver-toolbar">
            <div>
              <label>Search drivers</label>
              <input
                value={driverSearch}
                placeholder="Driver name or vehicle"
                onChange={e => setDriverSearch(e.target.value)}
              />
            </div>

            <div>
              <label>Filter approval status</label>
              <select
                value={driverFilter}
                onChange={e => setDriverFilter(e.target.value)}
              >
                <option value="all">All drivers</option>
                <option value="eligible">Eligible</option>
                <option value="ineligible">Not eligible</option>
                <option value="pending">Pending approval</option>
                <option value="approved">Approved</option>
                <option value="suspended">Suspended</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
          </div>

          <div className="mta-list">

            {filteredDrivers.map(driver => {
              const checks = [
                driver.vehicle_capacity_verified,
                driver.operating_licence_verified,
                driver.prdp_verified,
                driver.insurance_verified
              ].filter(Boolean).length;

              return (
                <article className="mta-card" key={driver.driver_id}>

                  <div className="mta-heading">
                    <strong>{driver.driver_name}</strong>
                    <span className={`mta-status ${
                      driver.eligibility_status === "Eligible"
                        ? "mta-eligible" : "mta-awaiting"
                    }`}>
                      {driver.approval_status}
                    </span>
                  </div>

                  <div className="mta-inset">
                    <small>Registered vehicle</small>
                    <h3>{driver.vehicle_type || "Not specified"}</h3>
                    <p className="mta-small">
                      Passenger capacity: {
                        driver.passenger_capacity || "Not configured"
                      }
                    </p>
                  </div>

                  <div className="mta-heading">
                    <small>Document verification (future stage)</small>
                    <strong>{checks}/4</strong>
                  </div>

                  <div className="mta-progress">
                    <div style={{width:`${checks * 25}%`}}/>
                  </div>

                  <p className="mta-small">
                    Eligibility: {driver.eligibility_status}
                  </p>

                  <div className="mta-actions">
                    <button
                      className="mta-btn primary"
                      disabled={busy}
                      onClick={() => editDriver(driver)}
                    >
                      Review driver
                    </button>
                  </div>

                  {driverEdit?.driver_id === driver.driver_id && (
                    <div className="mta-inset mta-form">

                      <h3>Driver approval</h3>


<p className="mta-small">
  Verify the vehicle capacity and supporting documents before approving this driver.
</p>

<label>
  <input type="checkbox" disabled={busy}
    checked={driverEdit.vehicle_capacity_verified}
    onChange={e => updateDriver({
      vehicle_capacity_verified: e.target.checked
    })}
  /> Vehicle capacity verified
</label>

<label>
  <input type="checkbox" disabled={busy}
    checked={driverEdit.operating_licence_verified}
    onChange={e => updateDriver({
      operating_licence_verified: e.target.checked
    })}
  /> Operating licence verified
</label>

<label>Operating licence expiry</label>
<input type="date" disabled={busy}
  value={driverEdit.operating_licence_expiry?.slice(0,10) || ""}
  onChange={e => updateDriver({
    operating_licence_expiry: e.target.value || null
  })}
/>

<label>
  <input type="checkbox" disabled={busy}
    checked={driverEdit.prdp_verified}
    onChange={e => updateDriver({
      prdp_verified: e.target.checked
    })}
  /> PrDP verified
</label>

<label>PrDP expiry</label>
<input type="date" disabled={busy}
  value={driverEdit.prdp_expiry?.slice(0,10) || ""}
  onChange={e => updateDriver({
    prdp_expiry: e.target.value || null
  })}
/>

<label>
  <input type="checkbox" disabled={busy}
    checked={driverEdit.insurance_verified}
    onChange={e => updateDriver({
      insurance_verified: e.target.checked
    })}
  /> Insurance verified
</label>

<label>Insurance expiry</label>
<input type="date" disabled={busy}
  value={driverEdit.insurance_expiry?.slice(0,10) || ""}
  onChange={e => updateDriver({
    insurance_expiry: e.target.value || null
  })}
/>

<label>Private admin notes</label>
                      <textarea
                        maxLength={2000}
                        disabled={busy}
                        rows={3}
                        value={driverEdit.admin_notes || ""}
                        onChange={e => updateDriver({
                          admin_notes:e.target.value
                        })}
                      />

                      <label>Approval decision</label>

                      <select
                        disabled={busy}
                        value={driverEdit.approval_status}
                        onChange={e => updateDriver({
                          approval_status:e.target.value
                        })}
                      >
                        <option value="pending">Pending</option>
                        <option value="approved" disabled={!approvalReady}>
                          Approved
                        </option>
                        <option value="rejected">Rejected</option>
                        <option value="suspended">Suspended</option>
                      </select>

                      {!approvalReady && (
                        <p className="mta-small">
                          Approval requires verified capacity and valid supporting documents.
                          
                        </p>
                      )}

                      <div className="mta-actions">
                        <button className="mta-btn"
                          disabled={busy}
                          onClick={() => setDriverEdit(null)}>
                          Cancel
                        </button>

                        <button className="mta-btn green"
                          disabled={busy || (
                            driverEdit.approval_status === "approved" &&
                            !approvalReady
                          )}
                          onClick={() => void saveDriverApproval()}>
                          {busy ? "Saving..." : "Save decision"}
                        </button>
                      </div>

                    </div>
                  )}

                </article>
              );
            })}

          </div>

          {!loading && filteredDrivers.length === 0 && (
            <p className="mta-small">No matching drivers.</p>
          )}

        </div>
      )}

      {tab === "customers" && (
        <div className="mta-list">
          {assignments.map(item => (
            <article className="mta-card" key={item.id}>
              <div className="mta-heading">
                <strong>{item.driver_name}</strong>
                <span className="mta-status">{item.status}</span>
              </div>

              <h3>{item.pickup_area} to {item.destination}</h3>

              <div className="mta-times">
                <div>
                  <small>Agreed monthly fare</small>
                  <b>{money(item.agreed_monthly_fare)}</b>
                </div>
                <div>
                  <small>Start date</small>
                  <b>{item.start_date?.slice(0,10)}</b>
                </div>
              </div>

              <ScheduleDisplay item={item}/>

              <p className="mta-small">
                First customer payment: {
                  item.first_customer_payment_confirmed_at
                    ? "Confirmed"
                    : "Not confirmed"
                }
              </p>

              <p className="mta-small">
                Customer contact: {item.whatsapp_number}
              </p>
            </article>
          ))}

          {!loading && assignments.length === 0 &&
            <p className="mta-small">No confirmed customers yet.</p>}
        </div>
      )}
    </section>
  );
}

const STYLE = `
.mta{
  --surface:#e9edf2;
  --ink:#283b50;
  --muted:#5c6b7c;
  --raised:6px 6px 13px #c3cad4,-6px -6px 13px #fff;
  --inset:inset 4px 4px 9px #c8cfd9,inset -4px -4px 9px #fff;
  color:var(--ink);
  background:var(--surface);
  border-radius:24px;
  padding:20px;
  margin-bottom:25px;
  font-size:13px;
}
.dark .mta{
  --surface:#252830;
  --ink:#e8edf5;
  --muted:#b1bdcc;
  --raised:6px 6px 13px #191b21,-5px -5px 12px #343842;
  --inset:inset 4px 4px 9px #191b21,inset -4px -4px 9px #343842;
}
.mta *{box-sizing:border-box;overflow-wrap:anywhere}
.mta h2{font-size:23px;font-weight:700;margin:8px 0}
.mta h3{font-size:15px;font-weight:650;margin:8px 0}
.mta p{margin:8px 0}
.mta small,.mta-small{font-size:11px;color:var(--muted)}
.mta-hero{
  padding:23px;
  border-radius:22px;
  background:linear-gradient(125deg,#263d54,#465a70,#936b65);
  color:white;
  box-shadow:var(--raised);
}
.mta-hero small{color:#ffb58c;letter-spacing:2px}
.mta-hero p{color:#e1e6ee}
.mta-refresh{
  background:#ffffff20;
  border:1px solid #ffffff40;
  border-radius:10px;
  padding:8px 14px;
  margin-top:10px;
  color:white;
}
.mta-metrics{
  display:grid;
  grid-template-columns:repeat(4,minmax(0,1fr));
  gap:15px;
  margin:20px 0;
}
.mta-card{
  padding:18px;
  border-radius:19px;
  background:var(--surface);
  box-shadow:var(--raised);
}
.mta-metric strong{
  display:block;
  font-size:28px;
  font-weight:650;
  color:#ed8153;
}
.mta-metric small{display:block}
.mta-tabs{
  display:flex;
  flex-wrap:wrap;
  gap:8px;
  padding:8px;
  border-radius:15px;
  box-shadow:var(--inset);
  margin:20px 0;
}
.mta-tabs button{
  flex:1;
  min-width:100px;
  border:0;
  padding:11px;
  border-radius:11px;
  font-size:12px;
  color:var(--ink);
}
.mta-tabs button.active{
  background:linear-gradient(130deg,#3c526d,#24354b);
  color:white;
  box-shadow:3px 4px 8px #18283b40;
}
.mta-list{
  display:grid;
  grid-template-columns:repeat(2,minmax(0,1fr));
  gap:18px;
}
.mta-heading{
  display:flex;
  justify-content:space-between;
  align-items:center;
  flex-wrap:wrap;
  gap:10px;
}
.mta-heading strong{text-transform:capitalize}
.mta-status{
  padding:5px 10px;
  border-radius:20px;
  font-size:11px;
  background:#6589a51a;
  text-transform:capitalize;
}
.mta-journey{
  border-left:3px solid #ef8153;
  padding-left:13px;
  margin:16px 0;
}
.mta-journey small,.mta-journey b{display:block}
.mta-journey b{margin-bottom:8px}
.mta-inset{
  padding:14px;
  border-radius:15px;
  background:var(--surface);
  box-shadow:var(--inset);
  margin:12px 0;
}
.mta-times{
  display:grid;
  grid-template-columns:1fr 1fr;
  gap:12px;
  margin:12px 0;
}
.mta-times small,.mta-times b{display:block}
.mta-times b{font-size:20px;font-weight:650}
.mta-days{display:flex;flex-wrap:wrap;gap:5px}
.mta-day{
  padding:6px 8px;
  border-radius:8px;
  font-size:10px;
  color:var(--muted);
  box-shadow:var(--inset);
}
.mta-day.active{
  background:linear-gradient(135deg,#405a75,#263d54);
  color:white;
  box-shadow:2px 3px 5px #18283b30;
}
.mta-actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:15px}
.mta-btn{
  display:inline-flex;
  align-items:center;
  justify-content:center;
  border:0;
  border-radius:12px;
  padding:11px 14px;
  font-size:12px;
  font-weight:650;
  background:var(--surface);
  color:var(--ink);
  box-shadow:var(--raised);
  text-decoration:none;
  cursor:pointer;
}
.mta-btn.primary{
  background:linear-gradient(135deg,#ff9862,#ed693a);
  color:white;
  box-shadow:3px 4px 9px #d76c4340;
}
.mta-btn.green{
  background:linear-gradient(135deg,#438d79,#28705f);
  color:white;
  box-shadow:3px 4px 9px #28705f30;
}
.mta button:disabled{opacity:.45;cursor:not-allowed}
.mta-form{margin-top:15px}
.mta-form label{display:block;margin:10px 0 6px;font-size:12px}
.mta-form input:not([type=checkbox]){
  display:block;
  width:100%;
  padding:12px;
  border:0;
  border-radius:11px;
  background:var(--surface);
  color:var(--ink);
  box-shadow:var(--inset);
}
.mta-form .mta-check{
  display:flex;
  gap:10px;
  align-items:flex-start;
  margin:14px 0;
}
.mta-check input{
  accent-color:#ed8153;
  width:17px;
  height:17px;
  flex-shrink:0;
}
.mta-driver-toolbar{
  display:grid;
  grid-template-columns:1fr 1fr;
  gap:15px;
  margin-bottom:22px;
}
.mta-form select,.mta-form textarea{
  display:block;
  width:100%;
  padding:12px;
  border:0;
  border-radius:12px;
  background:var(--surface);
  color:var(--ink);
  box-shadow:var(--inset);
  font:inherit;
}
.mta-progress{
  height:9px;
  border-radius:20px;
  box-shadow:var(--inset);
  overflow:hidden;
  margin:10px 0;
}
.mta-progress>div{
  height:100%;
  border-radius:20px;
  background:linear-gradient(90deg,#438d79,#68b7a0);
  transition:width .25s ease;
}
.mta-eligible{
  color:#26866b;
  background:#438d7920;
}
.mta-awaiting{
  color:#b47b36;
  background:#edb36620;
}
.dark .mta-eligible{color:#8edbc4}
.dark .mta-awaiting{color:#f5c28b}
@media(max-width:600px){
  .mta-driver-toolbar{grid-template-columns:1fr}
}
.mta-price{font-size:19px;color:#e88051;font-weight:650}
.mta-error,.mta-success{
  border-radius:12px;
  padding:13px;
  margin:12px 0;
}
.mta-error{background:#fce2df;color:#9a342a}
.mta-success{background:#dcefe5;color:#25634a}
.mta button:focus-visible,.mta input:focus-visible,.mta a:focus-visible{
  outline:2px solid #ed8153;
  outline-offset:3px;
}
@media(max-width:900px){
  .mta-list{grid-template-columns:1fr}
  .mta-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media(max-width:480px){
  .mta{padding:12px}
  .mta-card{padding:14px}
  .mta-hero{padding:17px}
  .mta h2{font-size:19px}
  .mta-times b{font-size:17px}
}

/* Compact neomorphic transport cards */

.mta .mta-list{
  align-items:start;
  gap:16px;
}

.mta .mta-list > .mta-card{
  align-self:start;
  height:auto;
  min-height:0;
  padding:15px;
  border-radius:22px;
  background:var(--surface);
  box-shadow:var(--raised);
}

.mta .mta-heading{
  gap:8px;
  margin-bottom:10px;
}

.mta .mta-heading h3{
  font-size:13px;
  font-weight:600;
  margin:0;
}

.mta .mta-schedules{
  display:grid;
  gap:10px;
  margin:12px 0;
}

.mta .mta-schedules .mta-inset{
  padding:11px 13px;
  border-radius:14px;
  box-shadow:var(--inset);
}

.mta .mta-schedules strong{
  font-size:12px;
  font-weight:600;
}

.mta .mta-times{
  margin:8px 0;
  gap:10px;
}

.mta .mta-times b{
  font-size:15px;
  font-weight:550;
}

.mta .mta-times small{
  font-size:10px;
}

.mta .mta-days{
  gap:5px;
  margin-top:8px;
}

.mta .mta-day{
  min-width:29px;
  padding:6px;
  border-radius:9px;
  font-size:10px;
}

.mta .mta-actions{
  gap:9px;
  margin-top:12px;
}

.mta .mta-btn{
  font-size:11px;
  padding:10px 13px;
  border-radius:12px;
}

.mta .mta-small{
  font-size:11px;
  line-height:1.5;
}


/* Passenger-style neomorphic admin requests */

.mta .mta-list > .mta-request-card{
  padding:0;
  overflow:hidden;
  border-radius:22px;
  background:linear-gradient(145deg,#f0f3f9,#e2e7f0);
  box-shadow:9px 9px 20px #bac3d080,
             -9px -9px 20px #ffffffa0;
  border:1px solid #ffffff70;
}

.mta-request-header{
  padding:15px 17px;
  color:white;
  background:linear-gradient(125deg,
    #233653 0%,#53658e 42%,#8d779e 76%,#bd7d88 100%);
}

.mta-request-header .mta-heading{
  margin-bottom:16px;
}

.mta-request-header .mta-heading strong{
  font-size:12px;
  font-weight:550;
  text-transform:capitalize;
  color:#f0f3fa;
}

.mta-request-header .mta-status{
  background:#ffffff20;
  color:#fff0e5;
  font-size:10px;
  padding:5px 10px;
  border-radius:20px;
  text-transform:capitalize;
}

.mta-route-horizontal{
  display:grid;
  grid-template-columns:minmax(0,1fr) 23px minmax(0,1fr);
  align-items:center;
  gap:12px;
}

.mta-route-horizontal small{
  display:block;
  color:#d5deed;
  font-size:10px;
  margin-bottom:5px;
}

.mta-route-horizontal b{
  display:block;
  font-size:14px;
  font-weight:550;
  color:white;
  overflow-wrap:anywhere;
}

.mta-request-body{
  padding:15px;
  color:#26364b;
}

.mta-request-details{
  display:grid;
  grid-template-columns:repeat(2,minmax(0,1fr));
  gap:16px 12px;
  margin-bottom:15px;
}

.mta-request-detail{
  display:flex;
  align-items:center;
  gap:10px;
  min-width:0;
}

.mta-raised-icon{
  width:34px;
  height:34px;
  flex-shrink:0;
  display:grid;
  place-items:center;
  border-radius:50%;
  color:#368c91;
  background:linear-gradient(145deg,#ffffff,#dce1ef);
  box-shadow:4px 4px 9px #b9c2d080,
             -4px -4px 9px #ffffff90;
}

.mta-request-detail strong{
  display:block;
  font-size:11px;
  font-weight:650;
}

.mta-request-detail small{
  display:block;
  font-size:11px;
  color:#526075;
  margin-top:4px;
  line-height:1.5;
}

.mta-schedule-toggle{
  border-radius:12px;
  padding:10px 12px;
  background:#e7ebf3;
  box-shadow:inset 3px 3px 7px #c3cad580,
             inset -3px -3px 7px #ffffff90;
}

.mta-schedule-toggle summary{
  cursor:pointer;
  font-size:11px;
  font-weight:550;
  color:#52658e;
}

.mta-request-card .mta-btn{
  background:linear-gradient(145deg,#f6f8fc,#dce2ed);
  color:#344766;
  box-shadow:4px 4px 9px #bac3d080,
             -4px -4px 9px #ffffff90;
}

.mta-request-card .mta-btn.primary{
  background:linear-gradient(115deg,#344766,#7769a5);
  color:white;
}

.mta-request-card .mta-btn:disabled{
  opacity:.5;
}

@media(max-width:420px){
  .mta-request-body{padding:12px}
  .mta-request-details{gap:12px 8px}
  .mta-request-detail{gap:7px}
  .mta-raised-icon{width:30px;height:30px}
}

`;