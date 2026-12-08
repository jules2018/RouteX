"use client";
import React, {useState} from "react";

const days = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const API_URL = (process.env.NEXT_PUBLIC_API_URL || "https://routex-1-z1hf.onrender.com").replace(/\/$/, "");
const pad=(n:number)=>String(n).padStart(2,"0");
function shiftTime(value:string,delta:number){const [h,m]=value.split(":").map(Number);const v=((h*60+m+delta)%1440+1440)%1440;return `${pad(Math.floor(v/60))}:${pad(v%60)}`;}
function shiftDate(value:string,delta:number){const d=new Date(value+"T12:00:00");d.setDate(d.getDate()+delta);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;}
function dateLabel(value:string){const d=new Date(value+"T12:00:00");return Number.isNaN(d.getTime())?"Select date":d.toLocaleDateString("en-ZA",{weekday:"short",day:"numeric",month:"short",year:"numeric"});}
export default function MonthlyTransportPage(){
const [step,setStep]=useState(0),[type,setType]=useState<"work"|"school">("work");
const [pickup,setPickup]=useState(""),[destination,setDestination]=useState("");
const [departure,setDeparture]=useState("07:00"),[returnTime,setReturnTime]=useState("16:00");
const [scheduleType,setScheduleType]=useState<"fixed"|"shift"|"rotating">("fixed");
const [rosterFrequency,setRosterFrequency]=useState("weekly");
const [scheduleNotes,setScheduleNotes]=useState("");
type ShiftPattern = {
    name:string;
    departure_time:string;
    return_time:string;
    return_next_day:boolean;
    operating_days:number[];
};
const [shifts,setShifts]=useState<ShiftPattern[]>([
    {
        name:"Morning shift",
        departure_time:"06:00",
        return_time:"14:00",
        return_next_day:false,
        operating_days:[1,2,3,4,5]
    }
]);

function updateShift(index:number,patch:Partial<ShiftPattern>){
    setShifts(old=>old.map((s,i)=>i===index?{...s,...patch}:s));
}

function addShift(){
    setShifts(old=>[...old,{
        name:`Shift ${old.length+1}`,
        departure_time:"14:00",
        return_time:"22:00",
        return_next_day:false,
        operating_days:[1,2,3,4,5]
    }]);
}

const todaySA = new Intl.DateTimeFormat("en-CA",{
    timeZone:"Africa/Johannesburg",
    year:"numeric",
    month:"2-digit",
    day:"2-digit"
}).format(new Date());

const [startDate,setStartDate]=useState(todaySA),[returnTrip,setReturnTrip]=useState(true);
const [travelDays,setTravelDays]=useState([1,2,3,4,5]),[count,setCount]=useState(1);
const [phone,setPhone]=useState(""),[consent,setConsent]=useState(false);
const [error,setError]=useState(""),[sending,setSending]=useState(false),[submitted,setSubmitted]=useState(false);
function validate(){if(step===0&&(!pickup.trim()||!destination.trim()||pickup.trim().length<2||destination.trim().length<2))return "Enter your pickup area and destination (at least two characters).";
if(step===1){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(startDate)||startDate<todaySA)
        return "Choose today or a future start date.";

    if(scheduleType==="fixed"&&travelDays.length===0)
        return "Choose at least one travel day.";

    if(scheduleType!=="fixed"){
        for(const s of shifts){
            if(!s.name.trim()||s.operating_days.length===0||
               !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.departure_time))
                return "Complete the name, pickup time and days for every shift.";

            if(returnTrip&&(
                !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.return_time)||
                (!s.return_next_day&&s.return_time<=s.departure_time)
            ))
                return "Check return times and select next day for overnight shifts.";
        }
    }
}
if(step===2){const p=phone.replace(/\D/g,"");if(!/^(0[1-9]\d{8}|27[1-9]\d{8})$/.test(p))return "Enter a valid South African WhatsApp number.";if(!consent)return "Please confirm consent to continue.";}return "";}
async function next(){const problem=validate();if(problem){setError(problem);return;}setError("");if(step<2){setStep(step+1);return;}
setSending(true);try{
        const passengerToken = JSON.parse(
            localStorage.getItem("passenger") || "null"
        )?.token;
const response=await fetch(`${API_URL}/monthly-transport/interests`,{method:"POST",headers:{
    "Content-Type":"application/json",
    ...(passengerToken ? {
        Authorization: "Bearer " + passengerToken
    } : {})
},body:JSON.stringify({transport_type:type,pickup_area:pickup.trim(),destination:destination.trim(),departure_time:scheduleType==="fixed"?departure:shifts[0].departure_time,
return_time:returnTrip?(scheduleType==="fixed"?returnTime:shifts[0].return_time):null,
needs_return:returnTrip,
operating_days:scheduleType==="fixed"?travelDays:Array.from(new Set(shifts.flatMap(s=>s.operating_days))).sort(),
schedule_type:scheduleType,
shift_schedules:scheduleType==="fixed"?[]:shifts.map(s=>({
    ...s,
    return_time:returnTrip?s.return_time:null,
    return_next_day:returnTrip&&s.return_next_day
})),
roster_frequency:scheduleType==="rotating"?rosterFrequency:null,
schedule_notes:scheduleNotes,passenger_count:count,whatsapp_number:phone,whatsapp_consent:consent,publication_consent:consent,preferred_start_date:startDate})});const json=await response.json().catch(()=>({}));if(!response.ok)throw new Error(json.error||"Unable to register interest. Please try again.");setSubmitted(true);}catch(e){setError(e instanceof Error?e.message:"Unable to register interest.");}finally{setSending(false);}}
const dayNames=travelDays.map(n=>days[n-1]).join(", ");
return <main className="rx-monthly wrap"><style>{STYLE}</style>

<div className="layout"><section className="surface" id="formSurface"><div className="stepbar" aria-label="Registration progress">{[0,1,2].map(n=><span key={n} className={`step ${n<=step?"active":""}`}/>)}</div>
{submitted?<div className="success" role="status"><div className="check">✓</div><h2>Transport request submitted!</h2><p>Thank you. RouteX has received your request. We may contact you on WhatsApp if a suitable driver becomes available. This is not a confirmed booking.</p></div>:<>
{step===0&&<><div className="eyebrow">Step 01 / 03</div><h2>Who needs a ride?</h2><p className="sub">Choose a transport category and tell us your regular journey.</p><div className="choices"><button type="button" className={`choice ${type==="work"?"selected":""}`} onClick={()=>setType("work")} aria-pressed={type==="work"}><span className="symbol">💼</span><strong>Work transport</strong><small>Daily commute to and from work</small></button><button type="button" className={`choice ${type==="school"?"selected":""}`} onClick={()=>setType("school")} aria-pressed={type==="school"}><span className="symbol">🎓</span><strong>School transport</strong><small>Parent or guardian enquiry</small></button></div><div className="field"><label htmlFor="rxPickup">Pickup area</label><input id="rxPickup" maxLength={150} placeholder="e.g. Rosedale" value={pickup} onChange={e=>setPickup(e.target.value)}/></div><div className="field"><label htmlFor="rxDest">{type==="school"?"School / drop-off destination":"Work / drop-off destination"}</label><input id="rxDest" maxLength={150} placeholder={type==="school"?"e.g. Hoërskool Duineveld":"e.g. Upington CBD"} value={destination} onChange={e=>setDestination(e.target.value)}/></div></>}
{step===1&&<><div className="eyebrow">Step 02 / 03</div><h2>Choose your schedule</h2><p className="sub">Select your preferred start date, regular travel days and pickup times.</p><div className="field"><label htmlFor="rxDate">Preferred start date</label><div className="date-picker"><button type="button" className="date-arrow" onClick={()=>setStartDate(shiftDate(startDate,-1))} aria-label="Previous day">‹</button><div className="date-center"><strong>{dateLabel(startDate)}</strong><small>{startDate}</small><input id="rxDate" type="date" value={startDate} onChange={e=>setStartDate(e.target.value)}/></div><button type="button" className="date-arrow" onClick={()=>setStartDate(shiftDate(startDate,1))} aria-label="Next day">›</button></div></div><div className="field">
    <label htmlFor="scheduleType">What is your work or school schedule?</label>
    <select id="scheduleType" value={scheduleType}
        onChange={e=>setScheduleType(e.target.value as "fixed"|"shift"|"rotating")}>
        <option value="fixed">Same times every day</option>
        <option value="shift">Different shifts or days</option>
        <option value="rotating">Rotating or changing roster</option>
    </select>
</div>

{scheduleType==="fixed"?<><div className="two"><div className="field"><label>Pickup time <small className="hint15">15 min intervals</small></label><div className="time-picker"><button type="button" className="time-arrow" onClick={()=>setDeparture(shiftTime(departure,-15))} aria-label="Earlier pickup">−</button><output className="time-display">{departure}</output><button type="button" className="time-arrow" onClick={()=>setDeparture(shiftTime(departure,15))} aria-label="Later pickup">+</button></div></div><div className="field"><label>Return pickup time <small className="hint15">15 min intervals</small></label><div className={`time-picker ${!returnTrip?"disabled":""}`}><button type="button" className="time-arrow" disabled={!returnTrip} onClick={()=>setReturnTime(shiftTime(returnTime,-15))} aria-label="Earlier return">−</button><output className="time-display">{returnTime}</output><button type="button" className="time-arrow" disabled={!returnTrip} onClick={()=>setReturnTime(shiftTime(returnTime,15))} aria-label="Later return">+</button></div></div></div><label className="toggle"><input type="checkbox" checked={returnTrip} onChange={e=>setReturnTrip(e.target.checked)}/> I need return transport</label><div className="field"><label>Travel days</label><div className="days">{days.map((name,i)=><button type="button" key={name} className={`day ${travelDays.includes(i+1)?"selected":""}`} aria-pressed={travelDays.includes(i+1)} onClick={()=>setTravelDays(old=>old.includes(i+1)?old.filter(x=>x!==i+1):[...old,i+1].sort())}>{name}</button>)}</div></div></>:<>
    {shifts.map((shift,index)=>(
        <div key={index} className="shift-card">
            <div className="shift-heading">
                <strong>Shift {index+1}</strong>
                {shifts.length>1&&
                    <button type="button" className="btn secondary"
                        onClick={()=>setShifts(old=>old.filter((_,i)=>i!==index))}>
                        Remove
                    </button>
                }
            </div>

            <div className="field">
                <label>Shift name</label>
                <input maxLength={80} value={shift.name}
                    onChange={e=>updateShift(index,{name:e.target.value})}
                    placeholder="e.g. Night shift"/>
            </div>

            <div className="two">
                <div className="field">
                    <label>Pickup time</label>
                    <input type="time" value={shift.departure_time}
                        onChange={e=>updateShift(index,{departure_time:e.target.value})}/>
                </div>
                {returnTrip&&
                    <div className="field">
                        <label>Return pickup time</label>
                        <input type="time" value={shift.return_time}
                            onChange={e=>updateShift(index,{return_time:e.target.value})}/>
                    </div>
                }
            </div>

            {returnTrip&&
                <label className="toggle">
                    <input type="checkbox" checked={shift.return_next_day}
                        onChange={e=>updateShift(index,{return_next_day:e.target.checked})}/>
                    Return journey is the following day
                </label>
            }

            <div className="field">
                <label>{scheduleType==="rotating"?"Possible pickup days":"Pickup days"}</label>
                <div className="days">
                    {days.map((name,i)=>(
                        <button type="button" key={name}
                            className={`day ${shift.operating_days.includes(i+1)?"selected":""}`}
                            aria-pressed={shift.operating_days.includes(i+1)}
                            onClick={()=>updateShift(index,{
                                operating_days:shift.operating_days.includes(i+1)
                                    ?shift.operating_days.filter(d=>d!==i+1)
                                    :[...shift.operating_days,i+1].sort()
                            })}>
                            {name}
                        </button>
                    ))}
                </div>
            </div>
        </div>
    ))}

    <button type="button" className="btn secondary"
        disabled={shifts.length>=14} onClick={addShift}>
        + Add another shift
    </button>

    {scheduleType==="rotating"&&
        <div className="field">
            <label>How often does your roster change?</label>
            <select value={rosterFrequency}
                onChange={e=>setRosterFrequency(e.target.value)}>
                <option value="weekly">Every week</option>
                <option value="fortnightly">Every two weeks</option>
                <option value="monthly">Every month</option>
                <option value="irregular">Irregularly</option>
            </select>
        </div>
    }

    <label className="toggle">
        <input type="checkbox" checked={returnTrip}
            onChange={e=>setReturnTrip(e.target.checked)}/>
        I need return transport
    </label>
</>}

<div className="field">
    <label>Additional schedule requirements (optional)</label>
    <textarea className="schedule-notes" rows={3} maxLength={500}
        value={scheduleNotes}
        onChange={e=>setScheduleNotes(e.target.value)}
        placeholder="Overtime, public holidays, changing shifts or special arrangements"/>
</div>
<div className="field"><label htmlFor="rxCount">Number of {type==="school"?"children":"passengers"}</label><select id="rxCount" value={count} onChange={e=>setCount(Number(e.target.value))}>{Array.from({length:10},(_,i)=><option key={i} value={i+1}>{i+1}</option>)}</select></div></>}
{step===2&&<><div className="eyebrow">Step 03 / 03</div><h2>Review your request</h2><p className="sub">Confirm your details and give permission for RouteX to contact you.</p><div className="review"><p><b>Transport:</b> {type==="work"?"Work":"School"}</p><p><b>Route:</b> {pickup} → {destination}</p><p><b>Preferred start:</b> {startDate}</p>{scheduleType==="fixed"?<>
    <p><b>Pickup:</b> {departure}</p>
    <p><b>Return:</b> {returnTrip?returnTime:"Not required"}</p>
    <p><b>Days:</b> {dayNames}</p>
</>:<>
    <p><b>Schedule:</b> {scheduleType==="rotating"?"Rotating roster":"Shift work"}</p>
    {shifts.map((s,i)=>(
        <div key={i} className="shift-review">
            <b>{s.name}</b>
            <p>Pickup: {s.departure_time}</p>
            <p>Return: {returnTrip?s.return_time:"Not required"}
                {returnTrip&&s.return_next_day?" (next day)":""}</p>
            <p>Days: {s.operating_days.map(d=>days[d-1]).join(", ")}</p>
        </div>
    ))}
    {scheduleType==="rotating"&&<p><b>Roster:</b> {rosterFrequency}</p>}
</>}
{scheduleNotes&&<p><b>Additional requirements:</b> {scheduleNotes}</p>}<p><b>{type==="school"?"Children":"Passengers"}:</b> {count}</p></div><div className="field"><label htmlFor="rxPhone">{type==="school"?"Parent / guardian WhatsApp number":"WhatsApp number"}</label><input id="rxPhone" type="tel" inputMode="tel" placeholder="e.g. 082 123 4567" value={phone} onChange={e=>setPhone(e.target.value)}/></div><label className="consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>I agree that RouteX may contact me on WhatsApp and share my general pickup area, destination, travel schedule and passenger count with eligible RouteX drivers so they can submit transport offers. My name, phone number and private address will not be shared before I accept an offer and give permission. This is not a confirmed booking. <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy policy</a>.</span></label></>}
{error&&<div className="error" role="alert">{error}</div>}<div className="actions">{step>0&&<button className="btn secondary" type="button" disabled={sending} onClick={()=>{setStep(step-1);setError("");}}>← Back</button>}<button className="btn primary" type="button" disabled={sending} onClick={next}>{sending?"Submitting…":step===2?"Register my interest ✓":"Continue →"}</button></div></>}
</section><aside className="surface aside"><div className="eyebrow">Live preview</div><h3>Your journey</h3><div className="mini"><small>Transport</small><b>{type==="work"?"Work transport":"School transport"}</b></div><div className="mini"><small>Pickup</small><b>{pickup||"Not selected"}</b></div><div className="mini"><small>Destination</small><b>{destination||"Not selected"}</b></div><div className="mini"><small>Preferred start</small><b>{startDate}</b></div><div className="mini"><small>Departure</small><b>{scheduleType==="fixed"?departure:`${shifts.length} shift patterns`}</b></div><div className="mini"><small>Travel days</small><b>{scheduleType==="fixed"?(dayNames||"None"):"Varies by shift"}</b></div><div className="notice">ⓘ This is an interest registration, not a confirmed booking. Transport arrangements and fares are subject to driver and customer agreement.</div></aside></div><p className="footer">RouteX • Upington · Register your interest. No payment required.</p></main>;
}

const STYLE = `
.shift-card{
    margin:14px 0;
    padding:16px;
    border:1px solid #d2d8e2;
    border-radius:17px;
    background:#e7ebf1;
}
.shift-heading{
    display:flex;
    align-items:center;
    justify-content:space-between;
    gap:10px;
    color:#263d52;
}
.shift-review{
    padding:10px;
    margin:10px 0;
    border-left:3px solid #ff711c;
    background:#ffffff70;
    border-radius:8px;
}
.schedule-notes{
    width:100%;
    padding:12px;
    border:1px solid #dce0e7;
    border-radius:13px;
    background:#edf0f4;
    color:#24272e;
    font:inherit;
    resize:vertical;
}

:root{--orange:#ff711c;--ink:#16181e;--muted:#69717c;--bg:#edf0f4;--shadow:10px 10px 24px #cdd2da,-10px -10px 24px #fff;--inset:inset 5px 5px 10px #cdd2da,inset -5px -5px 10px #fff}*{box-sizing:border-box}body{margin:0;background:radial-gradient(circle at 5% 0%,#e2e5eb,transparent 32%),var(--bg);font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;color:var(--ink)}button,input,select{font:inherit}button{cursor:pointer}button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #ff9a61;outline-offset:3px}.wrap{max-width:950px;margin:auto;padding:22px 16px 70px}.top{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:20px}.logo{font-weight:900;font-size:29px;letter-spacing:-1.6px}.logo span{color:var(--orange)}.tag{font-size:11px;font-weight:800;letter-spacing:.12em;color:#ac4c13}.pill{background:#fff;border:1px solid #e2e5ea;border-radius:30px;padding:9px 13px;font-size:12px;font-weight:750}.hero{background:linear-gradient(130deg,#111318,#252831);border-radius:28px;padding:30px;color:#fff;position:relative;overflow:hidden;box-shadow:0 18px 38px #171a2230}.hero:after{content:'X';position:absolute;right:15px;top:-110px;font-size:350px;font-weight:900;color:#ffffff08;pointer-events:none}.hero>*{position:relative;z-index:1}.hero h1{font-size:clamp(30px,5vw,47px);line-height:1.07;letter-spacing:-.05em;margin:10px 0}.hero h1 em{font-style:normal;color:#ff8a3b}.hero p{color:#d2d4db;max-width:520px;margin:0}.hero .hint{display:inline-flex;gap:8px;align-items:center;margin-top:22px;background:#ffffff14;border:1px solid #ffffff2c;border-radius:99px;padding:8px 12px;font-size:12px}.layout{display:grid;grid-template-columns:minmax(0,1fr) 260px;gap:22px;margin-top:25px}.surface{border-radius:25px;background:var(--bg);box-shadow:var(--shadow);padding:25px}.stepbar{display:flex;align-items:center;gap:10px;margin-bottom:22px}.step{flex:1;height:7px;border-radius:9px;background:#d9dde3;transition:background .3s}.step.active{background:var(--orange)}.eyebrow{font-size:11px;color:#b65b1b;font-weight:900;letter-spacing:.13em;text-transform:uppercase}.surface h2{font-size:25px;letter-spacing:-.035em;margin:5px 0}.sub{color:var(--muted);font-size:13px;margin:0 0 24px}.choices{display:grid;grid-template-columns:1fr 1fr;gap:14px}.choice{border:1px solid #ffffffaa;background:var(--bg);border-radius:20px;box-shadow:6px 6px 13px #cbd0d8,-6px -6px 13px #fff;text-align:left;padding:19px;transition:transform .2s,box-shadow .2s,border .2s;min-height:132px}.choice:hover{transform:translateY(-3px)}.choice.selected{box-shadow:var(--inset);border:2px solid var(--orange);background:#f2f3f6}.choice .symbol{font-size:27px;display:block;margin-bottom:8px}.choice strong{display:block;font-size:17px}.choice small{display:block;color:var(--muted);font-size:12px;margin-top:3px}.field{margin:16px 0}.field label{display:block;font-size:13px;font-weight:800;margin-bottom:8px}.field input,.field select{display:block;width:100%;border:1px solid #dce0e7;border-radius:15px;padding:14px 15px;background:#edf0f4;box-shadow:var(--inset);color:#24272e;min-height:52px}.field input::placeholder{color:#9096a0}.two{display:grid;grid-template-columns:1fr 1fr;gap:14px}.days{display:flex;gap:8px;flex-wrap:wrap}.day{min-width:49px;border:0;background:var(--bg);border-radius:13px;padding:12px;box-shadow:4px 4px 9px #cbd0d8,-4px -4px 9px #fff;font-weight:750}.day.selected{background:var(--orange);color:#fff;box-shadow:inset 3px 3px 6px #c45112,inset -2px -2px 6px #ffad77}.toggle{display:flex;align-items:center;gap:12px;font-weight:700;margin:15px 0}.toggle input,.consent input{width:19px;height:19px;accent-color:var(--orange)}.actions{display:flex;gap:12px;justify-content:space-between;margin-top:28px}.btn{border:0;border-radius:14px;padding:14px 21px;font-weight:850;transition:transform .15s}.btn:hover{transform:translateY(-2px)}.primary{background:linear-gradient(135deg,#ff8c37,#ff6815);color:#fff;box-shadow:5px 6px 14px #e36e2855}.secondary{background:var(--bg);box-shadow:5px 5px 11px #cbd0d8,-5px -5px 11px #fff;color:#3d434c}.aside{align-self:start;position:sticky;top:18px}.aside h3{margin:0 0 14px}.mini{padding:12px 0;border-bottom:1px solid #d7dce3}.mini small{display:block;color:var(--muted);font-size:11px}.mini b{font-size:13px;overflow-wrap:anywhere}.notice{margin-top:20px;padding:14px;border-radius:15px;background:#e1e5eb;color:#39404b;font-size:12px}.review{background:var(--bg);border-radius:18px;padding:14px;box-shadow:var(--inset)}.review p{margin:9px 0}.consent{display:flex;gap:10px;align-items:flex-start;margin:22px 0;font-size:13px;color:#515965}.consent input{flex-shrink:0;margin-top:2px}.error{color:#aa311a;font-size:13px;margin-top:12px;font-weight:700}.success{text-align:center;padding:35px 10px}.success .check{display:grid;place-items:center;background:#e6f9e9;color:#1c8b47;width:76px;height:76px;border-radius:50%;font-size:38px;margin:0 auto 20px;box-shadow:var(--shadow)}.hidden{display:none!important}.footer{text-align:center;font-size:12px;color:var(--muted);margin-top:28px}@media(max-width:750px){.layout{grid-template-columns:1fr}.aside{position:static;order:0}.aside .mini{display:inline-block;width:48%;vertical-align:top}.surface{padding:20px}.hero{padding:24px}}@media(max-width:480px){.choices,.two{grid-template-columns:1fr}.choice{min-height:110px}.hero h1{font-size:34px}.surface h2{font-size:23px}.wrap{padding:12px 12px 50px}.aside .mini{width:48%;padding:7px 0}.aside .notice{margin-top:10px}.aside{padding:15px}.aside h3{font-size:17px;margin-bottom:6px}.pill{font-size:10px}}@media(prefers-reduced-motion:reduce){*{transition:none!important;scroll-behavior:auto!important}}


.hero{background:linear-gradient(115deg,#1c354e 0%,#263d52 38%,#79565b 72%,#c45f4e 100%);color:#fff;box-shadow:10px 12px 28px #c4c9d1,-9px -9px 25px #fff;border:1px solid #ffffff30;padding:clamp(24px,5vw,42px);border-radius:30px}
.hero:after{content:'X';font-size:310px;right:10px;top:-75px;color:#ffffff0d}
.hero-brand{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:28px}
.hero .logo{font-size:31px;color:#fff}
.hero-location{font-size:11px;font-weight:900;letter-spacing:.12em;padding:9px 14px;background:#ffffff19;border:1px solid #ffffff48;border-radius:99px;color:#fff;box-shadow:0 5px 16px #1113}
.hero h1{color:#fff}.hero h1 em{color:#ff9b56}.hero p{color:#f2e9e5}
.hero .hint{color:#fff;background:#ffffff1c;border:1px solid #ffffff42;box-shadow:0 5px 14px #17191f35}
.hero .tag{color:#ffb37c!important}
@media(max-width:600px){.wrap{padding-top:14px}.hero-brand{margin-bottom:19px}.hero:after{font-size:220px;top:-40px;right:-18px}}


.hero{background:linear-gradient(112deg,#1b354e 0%,#243a50 40%,#76565b 75%,#c45e4d 100%)}
.hero h1 em{color:#ff9b70}.hero .tag{color:#ffb09b!important}
.date-picker,.time-picker{display:flex;align-items:center;gap:10px}.date-center{position:relative;flex:1;min-width:0;text-align:center;border-radius:17px;padding:11px 8px;background:#e9edf3;box-shadow:var(--inset);min-height:66px}.date-center strong{display:block;font-size:15px}.date-center small{font-size:11px;color:#617084}.date-center input{position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer}.date-arrow,.time-arrow{border:0;flex:0 0 46px;height:55px;border-radius:16px;background:#eef1f6;color:#1e3550;font-size:27px;font-weight:850;box-shadow:5px 5px 12px #cbd0d8,-5px -5px 12px #fff}.date-arrow:hover,.time-arrow:hover{color:#f16a24}.time-display{flex:1;display:grid;place-items:center;min-width:0;height:60px;border-radius:16px;background:#273b55;color:white;font-size:23px;font-weight:850;letter-spacing:.01em;box-shadow:inset 3px 3px 8px #142339,inset -3px -3px 8px #50617b}.time-picker.disabled{opacity:.4}.hint15{float:right;font-size:10px;color:#66788c;font-weight:400}.time-picker{gap:8px}.time-arrow{flex-basis:40px}.field label{min-height:20px}@media(max-width:580px){.two{grid-template-columns:1fr}.time-arrow{flex-basis:48px}.date-arrow{flex-basis:45px}}
/* Compact neomorphic layout */
body{font-size:13px}
.wrap{max-width:920px;padding-top:16px}
.hero{padding:clamp(20px,3vw,30px);border-radius:24px}
.hero-brand{margin-bottom:15px}
.hero .logo{font-size:25px}
.hero h1{font-size:clamp(28px,4vw,37px);margin:7px 0 9px;line-height:1.12}
.hero p{font-size:13px;line-height:1.55;max-width:570px}
.hero .hint{margin-top:14px;font-size:11px;padding:6px 10px}
.hero-location{font-size:10px;padding:7px 11px}
.layout{gap:17px;margin-top:19px;grid-template-columns:minmax(0,1fr) 245px}
.surface{padding:20px;border-radius:21px}
.surface h2{font-size:21px}
.sub{font-size:12px;margin-bottom:17px}
.stepbar{margin-bottom:16px}
.choice{min-height:104px;padding:14px;border-radius:16px}
.choice .symbol{font-size:23px;margin-bottom:5px}
.choice strong{font-size:14px}
.choice small{font-size:11px}
.field{margin:12px 0}
.field label{font-size:12px;margin-bottom:6px}
.field input,.field select{min-height:44px;padding:10px 12px;border-radius:13px;font-size:13px}
.two,.choices{gap:11px}
.day{min-width:42px;padding:9px 10px;border-radius:11px;font-size:12px}
.toggle,.consent{font-size:12px}
.actions{margin-top:19px}
.btn{padding:11px 16px;font-size:12px;border-radius:12px}
.date-center{min-height:55px;padding:8px}
.date-center strong{font-size:13px}
.date-arrow,.time-arrow{height:46px;flex-basis:39px;font-size:23px;border-radius:12px}
.time-display{height:49px;font-size:19px;border-radius:13px}
.aside h3{font-size:17px}
.mini{padding:9px 0}
.mini b{font-size:12px}
.notice{font-size:11px;padding:11px}
@media(max-width:750px){.layout{grid-template-columns:1fr}.surface{padding:17px}}
@media(max-width:480px){.choices{grid-template-columns:repeat(2,minmax(0,1fr))}.choice{min-height:110px;padding:11px}.choice strong{font-size:12px}.choice small{font-size:10px}.hero h1{font-size:29px}.hero{padding:20px}.two{grid-template-columns:1fr}}


/* RouteX monthly request dark theme */

.dark .rx-monthly {
    --ink: #f1f5f9;
    --muted: #b4bfce;
    --bg: #252a34;
    --shadow: 0 5px 16px #11131855;
    --inset: inset 2px 2px 6px #11131855;
    color: var(--ink);
    color-scheme: dark;
}

.dark .rx-monthly .surface {
    background: #252a34;
    border: 1px solid #ffffff12;
    box-shadow: var(--shadow);
}

.dark .rx-monthly h2,
.dark .rx-monthly h3,
.dark .rx-monthly strong,
.dark .rx-monthly label,
.dark .rx-monthly .mini b {
    color: #f1f5f9;
}

.dark .rx-monthly .sub,
.dark .rx-monthly .choice small,
.dark .rx-monthly .mini small,
.dark .rx-monthly .footer {
    color: #b4bfce;
}

.dark .rx-monthly .eyebrow {
    color: #ffad75;
}

.dark .rx-monthly .step {
    background: #414958;
}

.dark .rx-monthly .step.active {
    background: var(--orange);
}

.dark .rx-monthly .choice {
    background: #303644;
    border: 1px solid #424b5b;
    color: #f1f5f9;
    box-shadow: 0 3px 8px #11131840;
}

.dark .rx-monthly .choice.selected {
    background: #39332f;
    border: 2px solid #ff8a45;
    box-shadow: none;
}

.dark .rx-monthly .field input,
.dark .rx-monthly .field select,
.dark .rx-monthly .schedule-notes {
    background: #1b2029;
    border: 1px solid #414958;
    color: #f1f5f9;
    box-shadow: var(--inset);
}

.dark .rx-monthly input::placeholder,
.dark .rx-monthly textarea::placeholder {
    color: #a0aabd;
    opacity: 1;
}

.dark .rx-monthly select option {
    background: #252a34;
    color: #f1f5f9;
}

.dark .rx-monthly .date-center {
    background: #1b2029;
    box-shadow: var(--inset);
}

.dark .rx-monthly .date-center small,
.dark .rx-monthly .hint15 {
    color: #b4bfce;
}

.dark .rx-monthly .date-arrow,
.dark .rx-monthly .time-arrow,
.dark .rx-monthly .secondary,
.dark .rx-monthly .day {
    background: #343b49;
    color: #e2e8f0;
    border: 1px solid #ffffff12;
    box-shadow: 0 3px 8px #11131840;
}

.dark .rx-monthly .day.selected {
    background: #ff711c;
    color: #17191f;
    border-color: #ff9a61;
    box-shadow: none;
}

.dark .rx-monthly .shift-card,
.dark .rx-monthly .shift-review {
    background: #20252e;
    border-color: #414958;
    box-shadow: none;
}

.dark .rx-monthly .shift-heading {
    color: #f1f5f9;
}

.dark .rx-monthly .review,
.dark .rx-monthly .notice {
    background: #1d2531;
    color: #cbd5e1;
    box-shadow: none;
}

.dark .rx-monthly .mini {
    border-color: #ffffff15;
}

.dark .rx-monthly .consent {
    color: #cbd5e1;
}

.dark .rx-monthly .consent a {
    color: #ffad75;
    text-decoration: underline;
}

.dark .rx-monthly .error {
    color: #fca5a5;
}

.dark .rx-monthly .success .check {
    background: #203d30;
    color: #86efac;
    box-shadow: none;
}

.dark .rx-monthly .hero {
    box-shadow: 0 5px 18px #11131855;
}

.dark .rx-monthly .primary {
    color: #17191f;
    box-shadow: 0 4px 12px #ff711c25;
}

.dark .rx-monthly .pill {
    background: #303644;
    border-color: #414958;
    color: #e2e8f0;
}

.dark .rx-monthly button:disabled {
    opacity: .5;
    cursor: not-allowed;
}

`;
