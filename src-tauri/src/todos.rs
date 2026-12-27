use chrono::{DateTime, Datelike, Duration, Local, NaiveDate, NaiveDateTime, TimeZone, Timelike, Utc, Weekday};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::fs;
use std::thread;
use std::time::Duration as StdDuration;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_notification::NotificationExt;
use uuid::Uuid;

use crate::AppState;

// ── Tipos ───────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TodoList {
    pub id: String,
    pub name: String,
    pub color: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Todo {
    pub id: String,
    pub list_id: String,
    pub title: String,
    pub notes: String,
    pub done: bool,
    pub due_at: Option<i64>,
    pub remind_at: Option<i64>,
    pub recurrence: Option<String>,
    pub priority: i64,
    pub note_path: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reminder {
    pub id: String,
    pub todo_id: String,
    pub remind_at: i64,
    pub timezone: String,
    pub channel: String,
    pub status: String,
    pub external_id: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FiredReminder {
    pub reminder: Reminder,
    pub todo: Option<Todo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SchedulerInfo {
    pub platform: String,
    pub background_when_closed: bool,
    pub native_calendar: bool,
    pub mechanism: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSummary {
    pub imported: usize,
    pub skipped: usize,
}

fn now_ts() -> i64 {
    Utc::now().timestamp()
}

fn clean_opt(value: Option<String>) -> Option<String> {
    value.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

fn clean_title(title: &str) -> Result<String, String> {
    let t = title.trim();
    if t.is_empty() {
        return Err("El título de la tarea no puede estar vacío".into());
    }
    Ok(t.to_string())
}

fn check_list_exists(conn: &Connection, list_id: &str) -> Result<(), String> {
    let exists: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM todo_lists WHERE id = ?1",
            params![list_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    if exists.is_none() {
        return Err("La lista de tareas no existe".into());
    }
    Ok(())
}

// ── Esquema y datos iniciales ───────────────────────────────────────────

pub fn init_todo_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS todo_lists (
             id TEXT PRIMARY KEY,
             name TEXT NOT NULL,
             color TEXT,
             created_at INTEGER NOT NULL
         );
         CREATE TABLE IF NOT EXISTS todos (
             id TEXT PRIMARY KEY,
             list_id TEXT REFERENCES todo_lists(id) ON DELETE CASCADE,
             title TEXT NOT NULL,
             notes TEXT NOT NULL DEFAULT '',
             done INTEGER NOT NULL DEFAULT 0,
             due_at INTEGER,
             remind_at INTEGER,
             recurrence TEXT,
             priority INTEGER NOT NULL DEFAULT 0,
             note_path TEXT,
             created_at INTEGER NOT NULL,
             updated_at INTEGER NOT NULL
         );
         CREATE TABLE IF NOT EXISTS reminders (
             id TEXT PRIMARY KEY,
             todo_id TEXT NOT NULL REFERENCES todos(id) ON DELETE CASCADE,
             remind_at INTEGER NOT NULL,
             timezone TEXT NOT NULL,
             channel TEXT NOT NULL DEFAULT 'notification',
             status TEXT NOT NULL DEFAULT 'pending',
             external_id TEXT,
             created_at INTEGER NOT NULL
         );
         CREATE INDEX IF NOT EXISTS idx_todos_list ON todos(list_id);
         CREATE INDEX IF NOT EXISTS idx_todos_due ON todos(due_at);
         CREATE INDEX IF NOT EXISTS idx_reminders_todo ON reminders(todo_id);
         CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(status, remind_at);",
    )
    .map_err(|e| format!("Error inicializando tablas de Todos: {e}"))?;
    ensure_default_list(conn)?;
    Ok(())
}

fn ensure_default_list(conn: &Connection) -> Result<String, String> {
    let existing: Option<String> = conn
        .query_row(
            "SELECT id FROM todo_lists ORDER BY created_at ASC LIMIT 1",
            [],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    if let Some(id) = existing {
        return Ok(id);
    }
    let id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO todo_lists (id, name, color, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![id, "Personal", "#f59e0b", now_ts()],
    )
    .map_err(|e| format!("Error creando lista por defecto: {e}"))?;
    Ok(id)
}

// ── Planificador de recordatorios por plataforma ────────────────────────

pub trait ReminderScheduler: Send + Sync {
    fn schedule(&self, reminder: &Reminder, todo: &Todo) -> Result<Option<String>, String>;
    fn cancel(&self, external_id: &str) -> Result<(), String>;
    fn info(&self) -> SchedulerInfo;
}

/// Escritorio: la notificación se dispara desde el bucle en segundo plano de
/// la app mientras está abierta. Con la app cerrada se delega vía `.ics`.
pub struct DesktopScheduler;

impl ReminderScheduler for DesktopScheduler {
    fn schedule(&self, _reminder: &Reminder, _todo: &Todo) -> Result<Option<String>, String> {
        Ok(None)
    }
    fn cancel(&self, _external_id: &str) -> Result<(), String> {
        Ok(())
    }
    fn info(&self) -> SchedulerInfo {
        SchedulerInfo {
            platform: std::env::consts::OS.to_string(),
            background_when_closed: false,
            native_calendar: false,
            mechanism: "app-abierta".into(),
        }
    }
}

/// Móvil: reservado para Fase 6 (AlarmManager / UNUserNotificationCenter).
#[allow(dead_code)]
pub struct MobileScheduler;

impl ReminderScheduler for MobileScheduler {
    fn schedule(&self, _reminder: &Reminder, _todo: &Todo) -> Result<Option<String>, String> {
        Ok(None)
    }
    fn cancel(&self, _external_id: &str) -> Result<(), String> {
        Ok(())
    }
    fn info(&self) -> SchedulerInfo {
        SchedulerInfo {
            platform: std::env::consts::OS.to_string(),
            background_when_closed: false,
            native_calendar: false,
            mechanism: "app-abierta".into(),
        }
    }
}

pub fn platform_scheduler() -> Box<dyn ReminderScheduler> {
    #[cfg(desktop)]
    {
        Box::new(DesktopScheduler)
    }
    #[cfg(mobile)]
    {
        Box::new(MobileScheduler)
    }
    #[cfg(not(any(desktop, mobile)))]
    {
        Box::new(DesktopScheduler)
    }
}

#[tauri::command]
pub fn scheduler_info() -> SchedulerInfo {
    platform_scheduler().info()
}

// ── Recurrencia (RRULE básico) ──────────────────────────────────────────

fn local_from_date(date: NaiveDate, h: u32, m: u32, s: u32) -> Option<DateTime<Local>> {
    let naive = date.and_hms_opt(h, m, s)?;
    Local
        .from_local_datetime(&naive)
        .single()
        .or_else(|| Local.from_local_datetime(&naive).earliest())
}

fn weekday_from_code(code: &str) -> Option<Weekday> {
    match code.trim().to_uppercase().as_str() {
        "MO" => Some(Weekday::Mon),
        "TU" => Some(Weekday::Tue),
        "WE" => Some(Weekday::Wed),
        "TH" => Some(Weekday::Thu),
        "FR" => Some(Weekday::Fri),
        "SA" => Some(Weekday::Sat),
        "SU" => Some(Weekday::Sun),
        _ => None,
    }
}

fn parse_until(value: &str) -> Option<i64> {
    let v = value.trim();
    if v.len() == 8 && v.chars().all(|c| c.is_ascii_digit()) {
        let d = NaiveDate::parse_from_str(v, "%Y%m%d").ok()?;
        let dt = local_from_date(d, 23, 59, 59)?;
        return Some(dt.timestamp());
    }
    let clean = v.trim_end_matches('Z');
    let naive = chrono::NaiveDateTime::parse_from_str(clean, "%Y%m%dT%H%M%S").ok()?;
    if v.ends_with('Z') {
        Some(naive.and_utc().timestamp())
    } else {
        Some(
            Local
                .from_local_datetime(&naive)
                .single()
                .or_else(|| Local.from_local_datetime(&naive).earliest())?
                .timestamp(),
        )
    }
}

/// Devuelve la siguiente fecha de una RRULE simple a partir de `base`.
pub fn next_recurrence(base: i64, rrule: &str) -> Option<i64> {
    let mut freq = "";
    let mut interval: i64 = 1;
    let mut byday: Vec<Weekday> = Vec::new();
    let mut bymonthday: Vec<u32> = Vec::new();
    let mut until: Option<i64> = None;
    for part in rrule.split(';') {
        let Some((k, v)) = part.split_once('=') else { continue };
        match k.trim().to_uppercase().as_str() {
            "FREQ" => freq = match v.trim().to_uppercase().as_str() {
                "DAILY" => "DAILY",
                "WEEKLY" => "WEEKLY",
                "MONTHLY" => "MONTHLY",
                "YEARLY" => "YEARLY",
                _ => "",
            },
            "INTERVAL" => {
                if let Ok(n) = v.trim().parse::<i64>() {
                    if n > 0 {
                        interval = n;
                    }
                }
            }
            "UNTIL" => until = parse_until(v),
            "BYDAY" => {
                for code in v.split(',') {
                    if let Some(wd) = weekday_from_code(code) {
                        byday.push(wd);
                    }
                }
            }
            "BYMONTHDAY" => {
                for n in v.split(',') {
                    if let Ok(d) = n.trim().parse::<u32>() {
                        if (1..=31).contains(&d) {
                            bymonthday.push(d);
                        }
                    }
                }
            }
            _ => {}
        }
    }
    if freq.is_empty() {
        return None;
    }
    let local = Local.timestamp_opt(base, 0).single()?;
    let (h, m, s) = (local.hour(), local.minute(), local.second());
    let base_date = local.date_naive();

    let mut next_ts: Option<i64> = None;
    match freq {
        "DAILY" => {
            if let Some(dt) = local_from_date(base_date + Duration::days(interval), h, m, s) {
                next_ts = Some(dt.timestamp());
            }
        }
        "WEEKLY" => {
            if byday.is_empty() {
                if let Some(dt) = local_from_date(base_date + Duration::days(7 * interval), h, m, s) {
                    next_ts = Some(dt.timestamp());
                }
            } else {
                let base_monday = base_date
                    - Duration::days(base_date.weekday().num_days_from_monday() as i64);
                let limit = 7 * (interval + 1) * 4;
                for i in 1..=limit {
                    let cand = base_date + Duration::days(i);
                    if !byday.contains(&cand.weekday()) {
                        continue;
                    }
                    let cand_monday = cand
                        - Duration::days(cand.weekday().num_days_from_monday() as i64);
                    let weeks = (cand_monday - base_monday).num_days() / 7;
                    if weeks % interval != 0 {
                        continue;
                    }
                    if let Some(dt) = local_from_date(cand, h, m, s) {
                        if dt.timestamp() > base {
                            next_ts = Some(dt.timestamp());
                            break;
                        }
                    }
                }
            }
        }
        "MONTHLY" => {
            let implicit = bymonthday.is_empty();
            let days: Vec<u32> = if implicit {
                vec![base_date.day()]
            } else {
                bymonthday.clone()
            };
            let mut total = base_date.year() as i64 * 12 + base_date.month0() as i64;
            for _ in 0..120 {
                total += interval;
                let year = (total / 12) as i32;
                let month0 = (total % 12) as u32;
                let month = month0 + 1;
                if NaiveDate::from_ymd_opt(year, month, 1).is_none() {
                    break;
                }
                let next_first = if month == 12 {
                    NaiveDate::from_ymd_opt(year + 1, 1, 1)
                } else {
                    NaiveDate::from_ymd_opt(year, month + 1, 1)
                }?;
                let last_day = (next_first - Duration::days(1)).day();
                for &d in &days {
                    let day = if implicit && d > last_day { last_day } else { d };
                    if day > last_day {
                        continue;
                    }
                    let Some(date) = NaiveDate::from_ymd_opt(year, month, day) else {
                        continue;
                    };
                    if let Some(dt) = local_from_date(date, h, m, s) {
                        if dt.timestamp() > base {
                            next_ts = Some(dt.timestamp());
                            break;
                        }
                    }
                }
                if next_ts.is_some() {
                    break;
                }
            }
        }
        "YEARLY" => {
            let mut year = base_date.year();
            for _ in 0..40 {
                year += interval as i32;
                let Some(date) = NaiveDate::from_ymd_opt(year, base_date.month(), base_date.day())
                else {
                    continue;
                };
                if let Some(dt) = local_from_date(date, h, m, s) {
                    if dt.timestamp() > base {
                        next_ts = Some(dt.timestamp());
                        break;
                    }
                }
            }
        }
        _ => {}
    }
    let ts = next_ts?;
    if let Some(u) = until {
        if ts > u {
            return None;
        }
    }
    Some(ts)
}

/// Primera ocurrencia estrictamente posterior a `base`; si la tarea está
/// atrasada, avanza hasta quedar por delante de `now`.
fn next_occurrence(base: i64, rrule: &str, now: i64) -> Option<i64> {
    let mut cand = next_recurrence(base, rrule)?;
    let mut guard = 0;
    while cand <= now && guard < 500 {
        cand = next_recurrence(cand, rrule)?;
        guard += 1;
    }
    Some(cand)
}

// ── Mapeo de filas ──────────────────────────────────────────────────────

fn row_to_list(row: &rusqlite::Row) -> rusqlite::Result<TodoList> {
    Ok(TodoList {
        id: row.get(0)?,
        name: row.get(1)?,
        color: row.get(2)?,
        created_at: row.get(3)?,
    })
}

fn row_to_todo(row: &rusqlite::Row) -> rusqlite::Result<Todo> {
    Ok(Todo {
        id: row.get(0)?,
        list_id: row.get(1)?,
        title: row.get(2)?,
        notes: row.get(3)?,
        done: row.get::<_, i64>(4)? != 0,
        due_at: row.get(5)?,
        remind_at: row.get(6)?,
        recurrence: row.get(7)?,
        priority: row.get(8)?,
        note_path: row.get(9)?,
        created_at: row.get(10)?,
        updated_at: row.get(11)?,
    })
}

fn row_to_reminder(row: &rusqlite::Row) -> rusqlite::Result<Reminder> {
    Ok(Reminder {
        id: row.get(0)?,
        todo_id: row.get(1)?,
        remind_at: row.get(2)?,
        timezone: row.get(3)?,
        channel: row.get(4)?,
        status: row.get(5)?,
        external_id: row.get(6)?,
        created_at: row.get(7)?,
    })
}

const TODO_COLS: &str = "id, list_id, title, notes, done, due_at, remind_at, recurrence, priority, note_path, created_at, updated_at";
const REMINDER_COLS: &str = "id, todo_id, remind_at, timezone, channel, status, external_id, created_at";

fn load_todo(conn: &Connection, id: &str) -> Result<Option<Todo>, String> {
    conn.query_row(
        &format!("SELECT {TODO_COLS} FROM todos WHERE id = ?1"),
        params![id],
        row_to_todo,
    )
    .optional()
    .map_err(|e| e.to_string())
}

fn cancel_pending_reminders(conn: &Connection, todo_id: &str) -> Result<(), String> {
    let pending: Vec<Option<String>> = {
        let mut stmt = conn
            .prepare("SELECT external_id FROM reminders WHERE todo_id = ?1 AND status = 'pending'")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![todo_id], |r| r.get::<_, Option<String>>(0))
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| e.to_string())?);
        }
        out
    };
    conn.execute(
        "UPDATE reminders SET status = 'cancelled' WHERE todo_id = ?1 AND status = 'pending'",
        params![todo_id],
    )
    .map_err(|e| e.to_string())?;
    let sched = platform_scheduler();
    for ext in pending.into_iter().flatten() {
        let _ = sched.cancel(&ext);
    }
    Ok(())
}

fn sync_todo_reminder(conn: &Connection, todo: &Todo, timezone: &str) -> Result<(), String> {
    cancel_pending_reminders(conn, &todo.id)?;
    if todo.done {
        return Ok(());
    }
    let Some(remind_at) = todo.remind_at else {
        return Ok(());
    };
    let tz = if timezone.trim().is_empty() {
        "UTC".to_string()
    } else {
        timezone.trim().to_string()
    };
    let reminder = Reminder {
        id: Uuid::new_v4().to_string(),
        todo_id: todo.id.clone(),
        remind_at,
        timezone: tz,
        channel: "notification".into(),
        status: "pending".into(),
        external_id: None,
        created_at: now_ts(),
    };
    conn.execute(
        "INSERT INTO reminders (id, todo_id, remind_at, timezone, channel, status, external_id, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            reminder.id,
            reminder.todo_id,
            reminder.remind_at,
            reminder.timezone,
            reminder.channel,
            reminder.status,
            reminder.external_id,
            reminder.created_at
        ],
    )
    .map_err(|e| format!("Error guardando recordatorio: {e}"))?;
    let sched = platform_scheduler();
    if let Ok(Some(ext)) = sched.schedule(&reminder, todo) {
        conn.execute(
            "UPDATE reminders SET external_id = ?1 WHERE id = ?2",
            params![ext, reminder.id],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn emit_reminders_changed(app: &AppHandle) {
    let _ = app.emit("reminders:changed", ());
}

fn emit_todos_changed(app: &AppHandle) {
    let _ = app.emit("todos:changed", ());
}

// ── Comandos: listas ────────────────────────────────────────────────────

#[tauri::command]
pub fn list_todo_lists(state: State<'_, AppState>) -> Result<Vec<TodoList>, String> {
    let conn = state.db.lock().unwrap();
    ensure_default_list(&conn)?;
    let mut stmt = conn
        .prepare("SELECT id, name, color, created_at FROM todo_lists ORDER BY created_at ASC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], row_to_list)
        .map_err(|e| e.to_string())?;
    let mut lists = Vec::new();
    for row in rows {
        lists.push(row.map_err(|e| e.to_string())?);
    }
    Ok(lists)
}

#[tauri::command]
pub fn create_todo_list(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    color: Option<String>,
) -> Result<TodoList, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("El nombre de la lista no puede estar vacío".into());
    }
    let list = TodoList {
        id: Uuid::new_v4().to_string(),
        name: name.to_string(),
        color: clean_opt(color),
        created_at: now_ts(),
    };
    {
        let conn = state.db.lock().unwrap();
        conn.execute(
            "INSERT INTO todo_lists (id, name, color, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![list.id, list.name, list.color, list.created_at],
        )
        .map_err(|e| format!("Error creando lista: {e}"))?;
    }
    emit_todos_changed(&app);
    Ok(list)
}

#[tauri::command]
pub fn update_todo_list(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    name: String,
    color: Option<String>,
) -> Result<TodoList, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("El nombre de la lista no puede estar vacío".into());
    }
    let color = clean_opt(color);
    let list = {
        let conn = state.db.lock().unwrap();
        let changed = conn
            .execute(
                "UPDATE todo_lists SET name = ?1, color = ?2 WHERE id = ?3",
                params![name, color, id],
            )
            .map_err(|e| e.to_string())?;
        if changed == 0 {
            return Err("La lista no existe".into());
        }
        conn.query_row(
            "SELECT id, name, color, created_at FROM todo_lists WHERE id = ?1",
            params![id],
            row_to_list,
        )
        .map_err(|e| e.to_string())?
    };
    emit_todos_changed(&app);
    Ok(list)
}

#[tauri::command]
pub fn delete_todo_list(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    {
        let conn = state.db.lock().unwrap();
        conn.execute("DELETE FROM todo_lists WHERE id = ?1", params![id])
            .map_err(|e| format!("Error borrando lista: {e}"))?;
        ensure_default_list(&conn)?;
    }
    emit_todos_changed(&app);
    emit_reminders_changed(&app);
    Ok(())
}

// ── Comandos: tareas ────────────────────────────────────────────────────

#[tauri::command]
pub fn list_todos(
    state: State<'_, AppState>,
    list_id: Option<String>,
) -> Result<Vec<Todo>, String> {
    let conn = state.db.lock().unwrap();
    let mut todos = Vec::new();
    let query = match &list_id {
        Some(_) => format!("SELECT {TODO_COLS} FROM todos WHERE list_id = ?1 ORDER BY created_at ASC"),
        None => format!("SELECT {TODO_COLS} FROM todos ORDER BY created_at ASC"),
    };
    let mut stmt = conn.prepare(&query).map_err(|e| e.to_string())?;
    if let Some(list_id) = &list_id {
        let rows = stmt
            .query_map(params![list_id], row_to_todo)
            .map_err(|e| e.to_string())?;
        for row in rows {
            todos.push(row.map_err(|e| e.to_string())?);
        }
    } else {
        let rows = stmt.query_map([], row_to_todo).map_err(|e| e.to_string())?;
        for row in rows {
            todos.push(row.map_err(|e| e.to_string())?);
        }
    }
    Ok(todos)
}

#[tauri::command]
pub fn create_todo(
    app: AppHandle,
    state: State<'_, AppState>,
    list_id: String,
    title: String,
    notes: Option<String>,
    due_at: Option<i64>,
    remind_at: Option<i64>,
    recurrence: Option<String>,
    priority: Option<i64>,
    note_path: Option<String>,
    timezone: Option<String>,
) -> Result<Todo, String> {
    let title = clean_title(&title)?;
    let now = now_ts();
    let todo = Todo {
        id: Uuid::new_v4().to_string(),
        list_id,
        title,
        notes: notes.unwrap_or_default(),
        done: false,
        due_at,
        remind_at,
        recurrence: clean_opt(recurrence).map(|r| r.to_uppercase()),
        priority: priority.unwrap_or(0).clamp(0, 3),
        note_path: clean_opt(note_path),
        created_at: now,
        updated_at: now,
    };
    {
        let conn = state.db.lock().unwrap();
        check_list_exists(&conn, &todo.list_id)?;
        conn.execute(
            "INSERT INTO todos (id, list_id, title, notes, done, due_at, remind_at, recurrence, priority, note_path, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                todo.id,
                todo.list_id,
                todo.title,
                todo.notes,
                todo.done as i64,
                todo.due_at,
                todo.remind_at,
                todo.recurrence,
                todo.priority,
                todo.note_path,
                todo.created_at,
                todo.updated_at
            ],
        )
        .map_err(|e| format!("Error creando tarea: {e}"))?;
        sync_todo_reminder(&conn, &todo, timezone.as_deref().unwrap_or("UTC"))?;
    }
    emit_todos_changed(&app);
    emit_reminders_changed(&app);
    Ok(todo)
}

#[tauri::command]
pub fn update_todo(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    list_id: String,
    title: String,
    notes: Option<String>,
    due_at: Option<i64>,
    remind_at: Option<i64>,
    recurrence: Option<String>,
    priority: Option<i64>,
    note_path: Option<String>,
    timezone: Option<String>,
) -> Result<Todo, String> {
    let title = clean_title(&title)?;
    let todo = {
        let conn = state.db.lock().unwrap();
        let Some(existing) = load_todo(&conn, &id)? else {
            return Err("La tarea no existe".into());
        };
        check_list_exists(&conn, &list_id)?;
        let updated = Todo {
            id: existing.id,
            list_id,
            title,
            notes: notes.unwrap_or_default(),
            done: existing.done,
            due_at,
            remind_at,
            recurrence: clean_opt(recurrence).map(|r| r.to_uppercase()),
            priority: priority.unwrap_or(0).clamp(0, 3),
            note_path: clean_opt(note_path),
            created_at: existing.created_at,
            updated_at: now_ts(),
        };
        conn.execute(
            "UPDATE todos SET list_id = ?1, title = ?2, notes = ?3, due_at = ?4, remind_at = ?5,
             recurrence = ?6, priority = ?7, note_path = ?8, updated_at = ?9 WHERE id = ?10",
            params![
                updated.list_id,
                updated.title,
                updated.notes,
                updated.due_at,
                updated.remind_at,
                updated.recurrence,
                updated.priority,
                updated.note_path,
                updated.updated_at,
                updated.id
            ],
        )
        .map_err(|e| format!("Error actualizando tarea: {e}"))?;
        sync_todo_reminder(&conn, &updated, timezone.as_deref().unwrap_or("UTC"))?;
        updated
    };
    emit_todos_changed(&app);
    emit_reminders_changed(&app);
    Ok(todo)
}

#[tauri::command]
pub fn delete_todo(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    {
        let conn = state.db.lock().unwrap();
        cancel_pending_reminders(&conn, &id)?;
        conn.execute("DELETE FROM todos WHERE id = ?1", params![id])
            .map_err(|e| format!("Error borrando tarea: {e}"))?;
    }
    emit_todos_changed(&app);
    emit_reminders_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn set_todo_done(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    done: bool,
) -> Result<(), String> {
    {
        let conn = state.db.lock().unwrap();
        let Some(todo) = load_todo(&conn, &id)? else {
            return Err("La tarea no existe".into());
        };
        let now = now_ts();
        conn.execute(
            "UPDATE todos SET done = ?1, updated_at = ?2 WHERE id = ?3",
            params![done as i64, now, id],
        )
        .map_err(|e| e.to_string())?;
        if done {
            cancel_pending_reminders(&conn, &id)?;
            if let Some(rule) = &todo.recurrence {
                let next_due = todo
                    .due_at
                    .and_then(|base| next_occurrence(base, rule, now));
                let next_remind = todo
                    .remind_at
                    .and_then(|base| next_occurrence(base, rule, now));
                if next_due.is_some() || next_remind.is_some() {
                    let next = Todo {
                        id: Uuid::new_v4().to_string(),
                        list_id: todo.list_id.clone(),
                        title: todo.title.clone(),
                        notes: todo.notes.clone(),
                        done: false,
                        due_at: next_due,
                        remind_at: next_remind,
                        recurrence: todo.recurrence.clone(),
                        priority: todo.priority,
                        note_path: todo.note_path.clone(),
                        created_at: now,
                        updated_at: now,
                    };
                    conn.execute(
                        "INSERT INTO todos (id, list_id, title, notes, done, due_at, remind_at, recurrence, priority, note_path, created_at, updated_at)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                        params![
                            next.id,
                            next.list_id,
                            next.title,
                            next.notes,
                            next.done as i64,
                            next.due_at,
                            next.remind_at,
                            next.recurrence,
                            next.priority,
                            next.note_path,
                            next.created_at,
                            next.updated_at
                        ],
                    )
                    .map_err(|e| format!("Error creando siguiente repetición: {e}"))?;
                    sync_todo_reminder(&conn, &next, "Local")?;
                }
            }
        } else {
            let mut reopened = todo.clone();
            reopened.done = false;
            reopened.updated_at = now;
            sync_todo_reminder(&conn, &reopened, "Local")?;
        }
    }
    emit_todos_changed(&app);
    emit_reminders_changed(&app);
    Ok(())
}

// ── Comandos: recordatorios ─────────────────────────────────────────────

#[tauri::command]
pub fn schedule_reminder(
    app: AppHandle,
    state: State<'_, AppState>,
    todo_id: String,
    remind_at: i64,
    timezone: Option<String>,
    channel: Option<String>,
) -> Result<Reminder, String> {
    let reminder = {
        let conn = state.db.lock().unwrap();
        let Some(mut todo) = load_todo(&conn, &todo_id)? else {
            return Err("La tarea no existe".into());
        };
        let tz = clean_opt(timezone).unwrap_or_else(|| "UTC".into());
        let ch = clean_opt(channel).unwrap_or_else(|| "notification".into());
        cancel_pending_reminders(&conn, &todo_id)?;
        let mut reminder = Reminder {
            id: Uuid::new_v4().to_string(),
            todo_id: todo_id.clone(),
            remind_at,
            timezone: tz,
            channel: ch,
            status: "pending".into(),
            external_id: None,
            created_at: now_ts(),
        };
        conn.execute(
            "INSERT INTO reminders (id, todo_id, remind_at, timezone, channel, status, external_id, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                reminder.id,
                reminder.todo_id,
                reminder.remind_at,
                reminder.timezone,
                reminder.channel,
                reminder.status,
                reminder.external_id,
                reminder.created_at
            ],
        )
        .map_err(|e| format!("Error guardando recordatorio: {e}"))?;
        let sched = platform_scheduler();
        if let Ok(Some(ext)) = sched.schedule(&reminder, &todo) {
            conn.execute(
                "UPDATE reminders SET external_id = ?1 WHERE id = ?2",
                params![ext, reminder.id],
            )
            .map_err(|e| e.to_string())?;
            reminder.external_id = Some(ext);
        }
        todo.remind_at = Some(remind_at);
        todo.updated_at = now_ts();
        conn.execute(
            "UPDATE todos SET remind_at = ?1, updated_at = ?2 WHERE id = ?3",
            params![todo.remind_at, todo.updated_at, todo.id],
        )
        .map_err(|e| e.to_string())?;
        reminder
    };
    emit_todos_changed(&app);
    emit_reminders_changed(&app);
    Ok(reminder)
}

#[tauri::command]
pub fn cancel_reminder(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    {
        let conn = state.db.lock().unwrap();
        let existing: Option<Reminder> = conn
            .query_row(
                &format!("SELECT {REMINDER_COLS} FROM reminders WHERE id = ?1"),
                params![id],
                row_to_reminder,
            )
            .optional()
            .map_err(|e| e.to_string())?;
        let Some(reminder) = existing else {
            return Err("El recordatorio no existe".into());
        };
        conn.execute(
            "UPDATE reminders SET status = 'cancelled' WHERE id = ?1",
            params![reminder.id],
        )
        .map_err(|e| e.to_string())?;
        if let Some(ext) = &reminder.external_id {
            let _ = platform_scheduler().cancel(ext);
        }
        conn.execute(
            "UPDATE todos SET remind_at = NULL, updated_at = ?1
             WHERE id = ?2 AND remind_at = ?3
               AND NOT EXISTS (SELECT 1 FROM reminders WHERE todo_id = todos.id AND status = 'pending')",
            params![now_ts(), reminder.todo_id, reminder.remind_at],
        )
        .map_err(|e| e.to_string())?;
    }
    emit_todos_changed(&app);
    emit_reminders_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn list_reminders(
    state: State<'_, AppState>,
    todo_id: Option<String>,
) -> Result<Vec<Reminder>, String> {
    let conn = state.db.lock().unwrap();
    let mut reminders = Vec::new();
    let query = match &todo_id {
        Some(_) => format!("SELECT {REMINDER_COLS} FROM reminders WHERE todo_id = ?1 ORDER BY remind_at ASC"),
        None => format!("SELECT {REMINDER_COLS} FROM reminders ORDER BY remind_at ASC"),
    };
    let mut stmt = conn.prepare(&query).map_err(|e| e.to_string())?;
    if let Some(todo_id) = &todo_id {
        let rows = stmt
            .query_map(params![todo_id], row_to_reminder)
            .map_err(|e| e.to_string())?;
        for row in rows {
            reminders.push(row.map_err(|e| e.to_string())?);
        }
    } else {
        let rows = stmt
            .query_map([], row_to_reminder)
            .map_err(|e| e.to_string())?;
        for row in rows {
            reminders.push(row.map_err(|e| e.to_string())?);
        }
    }
    Ok(reminders)
}

#[tauri::command]
pub fn list_due_reminders(state: State<'_, AppState>) -> Result<Vec<Reminder>, String> {
    let conn = state.db.lock().unwrap();
    let mut stmt = conn
        .prepare(&format!(
            "SELECT {REMINDER_COLS} FROM reminders
             WHERE status = 'pending' AND remind_at <= ?1 ORDER BY remind_at ASC"
        ))
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![now_ts()], row_to_reminder)
        .map_err(|e| e.to_string())?;
    let mut reminders = Vec::new();
    for row in rows {
        reminders.push(row.map_err(|e| e.to_string())?);
    }
    Ok(reminders)
}

/// Dispara los recordatorios vencidos: los marca como `fired`, muestra la
/// notificación del sistema, emite `reminder:fired` y, si la tarea se repite,
/// programa la siguiente ocurrencia.
pub fn fire_due_reminders(app: &AppHandle) {
    let now = now_ts();
    let fired: Vec<FiredReminder> = {
        let state = app.state::<AppState>();
        let conn = state.db.lock().unwrap();
        let due: Vec<Reminder> = {
            let Ok(mut stmt) = conn.prepare(&format!(
                "SELECT {REMINDER_COLS} FROM reminders
                 WHERE status = 'pending' AND remind_at <= ?1 ORDER BY remind_at ASC LIMIT 50"
            )) else {
                return;
            };
            let Ok(rows) = stmt.query_map(params![now], row_to_reminder) else {
                return;
            };
            rows.filter_map(|r| r.ok()).collect()
        };
        let mut out = Vec::new();
        for mut reminder in due {
            let _ = conn.execute(
                "UPDATE reminders SET status = 'fired' WHERE id = ?1",
                params![reminder.id],
            );
            reminder.status = "fired".into();
            let todo = load_todo(&conn, &reminder.todo_id).ok().flatten();
            if let Some(todo) = &todo {
                if !todo.done {
                    if let Some(rule) = &todo.recurrence {
                        if let Some(next_remind) =
                            next_occurrence(reminder.remind_at, rule, now)
                        {
                            let next_due = todo
                                .due_at
                                .and_then(|base| next_occurrence(base, rule, now));
                            let next_reminder = Reminder {
                                id: Uuid::new_v4().to_string(),
                                todo_id: todo.id.clone(),
                                remind_at: next_remind,
                                timezone: reminder.timezone.clone(),
                                channel: reminder.channel.clone(),
                                status: "pending".into(),
                                external_id: None,
                                created_at: now_ts(),
                            };
                            let _ = conn.execute(
                                "INSERT INTO reminders (id, todo_id, remind_at, timezone, channel, status, external_id, created_at)
                                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                                params![
                                    next_reminder.id,
                                    next_reminder.todo_id,
                                    next_reminder.remind_at,
                                    next_reminder.timezone,
                                    next_reminder.channel,
                                    next_reminder.status,
                                    next_reminder.external_id,
                                    next_reminder.created_at
                                ],
                            );
                            let mut updated_todo = todo.clone();
                            updated_todo.remind_at = Some(next_remind);
                            updated_todo.due_at = next_due;
                            updated_todo.updated_at = now_ts();
                            let _ = conn.execute(
                                "UPDATE todos SET remind_at = ?1, due_at = ?2, updated_at = ?3 WHERE id = ?4",
                                params![
                                    updated_todo.remind_at,
                                    updated_todo.due_at,
                                    updated_todo.updated_at,
                                    updated_todo.id
                                ],
                            );
                            let sched = platform_scheduler();
                            if let Ok(Some(ext)) = sched.schedule(&next_reminder, &updated_todo) {
                                let _ = conn.execute(
                                    "UPDATE reminders SET external_id = ?1 WHERE id = ?2",
                                    params![ext, next_reminder.id],
                                );
                            }
                        }
                    }
                }
            }
            out.push(FiredReminder { reminder, todo });
        }
        out
    };
    if fired.is_empty() {
        return;
    }
    for item in &fired {
        let title = item
            .todo
            .as_ref()
            .map(|t| t.title.clone())
            .unwrap_or_else(|| "Recordatorio".into());
        let body = item
            .todo
            .as_ref()
            .map(|t| {
                if t.notes.trim().is_empty() {
                    "Recordatorio de Sefer".to_string()
                } else {
                    t.notes.trim().chars().take(160).collect()
                }
            })
            .unwrap_or_else(|| "Recordatorio de Sefer".into());
        let _ = app
            .notification()
            .builder()
            .title(title)
            .body(body)
            .show();
        let _ = app.emit("reminder:fired", item);
    }
    emit_todos_changed(app);
    emit_reminders_changed(app);
}

pub fn start_reminder_loop(app: AppHandle) {
    thread::spawn(move || {
        thread::sleep(StdDuration::from_secs(2));
        loop {
            fire_due_reminders(&app);
            thread::sleep(StdDuration::from_secs(10));
        }
    });
}

// ── Calendario: exportar/importar .ics (RFC 5545) ───────────────────────

fn ics_escape(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace(';', "\\;")
        .replace(',', "\\,")
        .replace("\r\n", "\\n")
        .replace('\n', "\\n")
        .replace('\r', "")
}

fn ics_fold(line: &str) -> String {
    let mut out = String::new();
    let mut count = 0usize;
    for ch in line.chars() {
        let len = ch.len_utf8();
        if count + len > 75 {
            out.push_str("\r\n ");
            count = 1;
        }
        out.push(ch);
        count += len;
    }
    out
}

fn ics_utc(ts: i64) -> String {
    Utc.timestamp_opt(ts, 0)
        .single()
        .map(|d| d.format("%Y%m%dT%H%M%SZ").to_string())
        .unwrap_or_else(|| "19700101T000000Z".to_string())
}

fn ics_duration(seconds: i64) -> String {
    let sign = if seconds < 0 { "-" } else { "" };
    let mut rest = seconds.abs();
    let days = rest / 86400;
    rest %= 86400;
    let hours = rest / 3600;
    rest %= 3600;
    let mins = rest / 60;
    let secs = rest % 60;
    let mut out = format!("{sign}P");
    if days > 0 {
        out.push_str(&format!("{days}D"));
    }
    if hours > 0 || mins > 0 || secs > 0 || days == 0 {
        out.push('T');
        if hours > 0 {
            out.push_str(&format!("{hours}H"));
        }
        if mins > 0 {
            out.push_str(&format!("{mins}M"));
        }
        if secs > 0 || (hours == 0 && mins == 0) {
            out.push_str(&format!("{secs}S"));
        }
    }
    out
}

fn parse_ics_duration(raw: &str) -> Option<i64> {
    let mut value = raw.trim();
    let mut sign = 1i64;
    if let Some(rest) = value.strip_prefix('-') {
        sign = -1;
        value = rest;
    } else if let Some(rest) = value.strip_prefix('+') {
        value = rest;
    }
    let value = value.strip_prefix('P')?.to_uppercase();
    let mut total: i64 = 0;
    let mut num = String::new();
    let mut in_time = false;
    for ch in value.chars() {
        match ch {
            'T' => in_time = true,
            '0'..='9' => num.push(ch),
            'W' | 'D' | 'H' | 'M' | 'S' => {
                let n: i64 = num.parse().ok()?;
                num.clear();
                let mult = match ch {
                    'W' => 7 * 86400,
                    'D' => 86400,
                    'H' => 3600,
                    'M' if in_time => 60,
                    'S' => 1,
                    _ => return None,
                };
                total += n * mult;
            }
            _ => return None,
        }
    }
    if !num.is_empty() {
        return None;
    }
    Some(total * sign)
}

fn build_ics(
    conn: &Connection,
    list_id: Option<&str>,
    include_completed: bool,
) -> Result<(String, usize), String> {
    let query = match list_id {
        Some(_) => {
            "SELECT t.id, t.list_id, t.title, t.notes, t.done, t.due_at, t.remind_at, t.recurrence,
                    t.priority, t.note_path, t.created_at, t.updated_at, COALESCE(l.name, '')
             FROM todos t LEFT JOIN todo_lists l ON l.id = t.list_id
             WHERE t.list_id = ?1
             ORDER BY t.due_at IS NULL, t.due_at ASC, t.created_at ASC"
        }
        None => {
            "SELECT t.id, t.list_id, t.title, t.notes, t.done, t.due_at, t.remind_at, t.recurrence,
                    t.priority, t.note_path, t.created_at, t.updated_at, COALESCE(l.name, '')
             FROM todos t LEFT JOIN todo_lists l ON l.id = t.list_id
             ORDER BY t.due_at IS NULL, t.due_at ASC, t.created_at ASC"
        }
    };
    let mut stmt = conn.prepare(query).map_err(|e| e.to_string())?;
    let mut items: Vec<(Todo, String)> = Vec::new();
    if let Some(list_id) = list_id {
        let rows = stmt
            .query_map(params![list_id], |row| {
                Ok((row_to_todo(row)?, row.get::<_, String>(12)?))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            items.push(row.map_err(|e| e.to_string())?);
        }
    } else {
        let rows = stmt
            .query_map([], |row| Ok((row_to_todo(row)?, row.get::<_, String>(12)?)))
            .map_err(|e| e.to_string())?;
        for row in rows {
            items.push(row.map_err(|e| e.to_string())?);
        }
    }

    let stamp = ics_utc(now_ts());
    let mut lines: Vec<String> = vec![
        "BEGIN:VCALENDAR".into(),
        "VERSION:2.0".into(),
        "PRODID:-//Sefer//Todos//ES".into(),
        "CALSCALE:GREGORIAN".into(),
        "METHOD:PUBLISH".into(),
    ];
    let mut events = 0usize;
    for (todo, list_name) in &items {
        if todo.done && !include_completed {
            continue;
        }
        let Some(start) = todo.due_at.or(todo.remind_at) else {
            continue;
        };
        events += 1;
        lines.push("BEGIN:VEVENT".into());
        lines.push(format!("UID:{}@sefer.local", todo.id));
        lines.push(format!("DTSTAMP:{stamp}"));
        lines.push(format!("DTSTART:{}", ics_utc(start)));
        lines.push(format!("DTEND:{}", ics_utc(start + 30 * 60)));
        lines.push(format!("SUMMARY:{}", ics_escape(&todo.title)));
        if !todo.notes.trim().is_empty() {
            lines.push(format!("DESCRIPTION:{}", ics_escape(todo.notes.trim())));
        }
        if !list_name.trim().is_empty() {
            lines.push(format!("CATEGORIES:{}", ics_escape(list_name.trim())));
        }
        lines.push("STATUS:CONFIRMED".into());
        lines.push(format!("X-SEFER-LIST-ID:{}", ics_escape(&todo.list_id)));
        if let Some(rule) = &todo.recurrence {
            if !rule.trim().is_empty() {
                lines.push(format!("RRULE:{}", rule.trim()));
            }
        }
        if let Some(remind_at) = todo.remind_at {
            let trigger = remind_at - start;
            lines.push("BEGIN:VALARM".into());
            lines.push("ACTION:DISPLAY".into());
            lines.push(format!("DESCRIPTION:{}", ics_escape(&todo.title)));
            lines.push(format!("TRIGGER:{}", ics_duration(trigger)));
            lines.push("END:VALARM".into());
        }
        lines.push("END:VEVENT".into());
    }
    lines.push("END:VCALENDAR".into());
    let body: Vec<String> = lines.iter().map(|l| ics_fold(l)).collect();
    Ok((body.join("\r\n") + "\r\n", events))
}

fn unfold_ics(text: &str) -> Vec<String> {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    let mut lines: Vec<String> = Vec::new();
    for raw in normalized.split('\n') {
        if let Some(rest) = raw.strip_prefix(' ').or_else(|| raw.strip_prefix('\t')) {
            if let Some(last) = lines.last_mut() {
                last.push_str(rest);
            } else {
                lines.push(rest.to_string());
            }
        } else {
            lines.push(raw.to_string());
        }
    }
    lines
}

fn parse_ics_prop(line: &str) -> Option<(String, Vec<(String, String)>, String)> {
    let (left, value) = line.split_once(':')?;
    let mut parts = left.split(';');
    let name = parts.next()?.trim().to_uppercase();
    if name.is_empty() {
        return None;
    }
    let mut params_out = Vec::new();
    for part in parts {
        if let Some((k, v)) = part.split_once('=') {
            params_out.push((
                k.trim().to_uppercase(),
                v.trim().trim_matches('"').to_string(),
            ));
        }
    }
    Some((name, params_out, value.to_string()))
}

fn parse_ics_datetime(value: &str) -> Option<i64> {
    let v = value.trim();
    if v.is_empty() {
        return None;
    }
    if v.len() == 8 && v.chars().all(|c| c.is_ascii_digit()) {
        let d = NaiveDate::parse_from_str(v, "%Y%m%d").ok()?;
        return local_from_date(d, 0, 0, 0).map(|dt| dt.timestamp());
    }
    if let Some(stripped) = v.strip_suffix('Z') {
        let naive = NaiveDateTime::parse_from_str(stripped, "%Y%m%dT%H%M%S").ok()?;
        return Some(Utc.from_utc_datetime(&naive).timestamp());
    }
    let clean = v
        .strip_suffix('Z')
        .unwrap_or(v);
    let naive = NaiveDateTime::parse_from_str(clean, "%Y%m%dT%H%M%S").ok()?;
    Local
        .from_local_datetime(&naive)
        .single()
        .or_else(|| Local.from_local_datetime(&naive).earliest())
        .map(|dt| dt.timestamp())
}

fn parse_ics_description(value: &str) -> String {
    value
        .replace("\\n", "\n")
        .replace("\\N", "\n")
        .replace("\\,", ",")
        .replace("\\;", ";")
        .replace("\\\\", "\\")
}

struct PendingEvent {
    summary: String,
    notes: String,
    due_at: Option<i64>,
    remind_at: Option<i64>,
    recurrence: Option<String>,
    timezone: String,
}

fn parse_ics_events(text: &str) -> (Vec<PendingEvent>, usize) {
    let lines = unfold_ics(text);
    let mut events = Vec::new();
    let mut skipped = 0usize;
    let mut in_component = false;
    let mut in_alarm = false;
    let mut summary = String::new();
    let mut notes = String::new();
    let mut dtstart: Option<i64> = None;
    let mut due: Option<i64> = None;
    let mut recurrence: Option<String> = None;
    let mut timezone: Option<String> = None;
    let mut alarms: Vec<String> = Vec::new();

    for line in &lines {
        let trimmed = line.trim();
        let upper = trimmed.to_uppercase();
        if upper == "BEGIN:VEVENT" || upper == "BEGIN:VTODO" {
            in_component = true;
            in_alarm = false;
            summary.clear();
            notes.clear();
            dtstart = None;
            due = None;
            recurrence = None;
            timezone = None;
            alarms.clear();
            continue;
        }
        if upper == "END:VEVENT" || upper == "END:VTODO" {
            if in_component {
                let base = dtstart.or(due);
                let mut remind_at: Option<i64> = None;
                for raw in &alarms {
                    let t = raw.trim();
                    let candidate = if let Some(offset) = parse_ics_duration(t) {
                        base.map(|b| b + offset)
                    } else {
                        parse_ics_datetime(t)
                    };
                    if let Some(ts) = candidate {
                        remind_at = Some(match remind_at {
                            Some(prev) => prev.min(ts),
                            None => ts,
                        });
                    }
                }
                if base.is_none() && remind_at.is_none() {
                    skipped += 1;
                } else {
                    let now = now_ts();
                    if let Some(r) = remind_at {
                        if r <= now {
                            remind_at = None;
                        }
                    }
                    let title = if summary.trim().is_empty() {
                        "Evento importado".to_string()
                    } else {
                        summary.trim().to_string()
                    };
                    events.push(PendingEvent {
                        summary: title,
                        notes: notes.trim().to_string(),
                        due_at: base,
                        remind_at,
                        recurrence: recurrence
                            .take()
                            .filter(|r| !r.trim().is_empty())
                            .map(|r| r.to_uppercase()),
                        timezone: timezone.clone().unwrap_or_else(|| "Local".into()),
                    });
                }
            }
            in_component = false;
            in_alarm = false;
            continue;
        }
        if !in_component {
            continue;
        }
        if upper == "BEGIN:VALARM" {
            in_alarm = true;
            continue;
        }
        if upper == "END:VALARM" {
            in_alarm = false;
            continue;
        }
        let Some((name, params, value)) = parse_ics_prop(line) else {
            continue;
        };
        if in_alarm {
            if name == "TRIGGER" {
                alarms.push(value.trim().to_string());
            }
            continue;
        }
        match name.as_str() {
            "SUMMARY" => summary = value.trim().to_string(),
            "DESCRIPTION" => notes = parse_ics_description(&value),
            "DTSTART" => {
                dtstart = parse_ics_datetime(&value);
                if timezone.is_none() {
                    timezone = params
                        .iter()
                        .find(|(k, _)| k == "TZID")
                        .map(|(_, v)| v.clone());
                }
            }
            "DUE" => due = parse_ics_datetime(&value),
            "RRULE" => recurrence = Some(value.trim().to_string()),
            _ => {}
        }
    }
    (events, skipped)
}

fn import_ics_text(
    conn: &Connection,
    text: &str,
    list_id: Option<&str>,
) -> Result<ImportSummary, String> {
    let target_list = match list_id {
        Some(id) => {
            if check_list_exists(conn, id).is_ok() {
                id.to_string()
            } else {
                ensure_default_list(conn)?
            }
        }
        None => ensure_default_list(conn)?,
    };
    let (events, mut skipped) = parse_ics_events(text);
    let mut imported = 0usize;
    for event in events {
        let now = now_ts();
        let todo = Todo {
            id: Uuid::new_v4().to_string(),
            list_id: target_list.clone(),
            title: event.summary,
            notes: event.notes,
            done: false,
            due_at: event.due_at,
            remind_at: event.remind_at,
            recurrence: event.recurrence,
            priority: 0,
            note_path: None,
            created_at: now,
            updated_at: now,
        };
        let result = conn
            .execute(
                "INSERT INTO todos (id, list_id, title, notes, done, due_at, remind_at, recurrence, priority, note_path, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                params![
                    todo.id,
                    todo.list_id,
                    todo.title,
                    todo.notes,
                    todo.done as i64,
                    todo.due_at,
                    todo.remind_at,
                    todo.recurrence,
                    todo.priority,
                    todo.note_path,
                    todo.created_at,
                    todo.updated_at
                ],
            )
            .map_err(|e| e.to_string())
            .and_then(|_| sync_todo_reminder(conn, &todo, &event.timezone));
        match result {
            Ok(()) => imported += 1,
            Err(_) => skipped += 1,
        }
    }
    Ok(ImportSummary { imported, skipped })
}

#[tauri::command]
pub fn export_ics(
    state: State<'_, AppState>,
    path: String,
    list_id: Option<String>,
    include_completed: Option<bool>,
) -> Result<usize, String> {
    let (content, count) = {
        let conn = state.db.lock().unwrap();
        build_ics(
            &conn,
            list_id.as_deref(),
            include_completed.unwrap_or(true),
        )?
    };
    fs::write(&path, content).map_err(|e| format!("Error escribiendo .ics: {e}"))?;
    Ok(count)
}

#[tauri::command]
pub fn import_ics(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    list_id: Option<String>,
) -> Result<ImportSummary, String> {
    let text = fs::read_to_string(&path).map_err(|e| format!("Error leyendo .ics: {e}"))?;
    let summary = {
        let conn = state.db.lock().unwrap();
        import_ics_text(&conn, &text, list_id.as_deref())?
    };
    emit_todos_changed(&app);
    emit_reminders_changed(&app);
    Ok(summary)
}
