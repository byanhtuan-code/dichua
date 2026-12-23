//! Rooms. A host opens one and gets a code; others join by code. Messages
//! between members are relayed untouched. A room lives as long as its host is
//! connected.
//!
//!   -> {"t":"host"}                      <- {"t":"room","code":"MOTH","id":3,"at":"https://192.168.1.5:8790/","you":"192.168.1.5"}
//!                                        ("at": where others on the network find the game, or null;
//!                                        "you": the asker's own address, if it is one of a home network)
//!   -> {"t":"host","code":"MOTH"}        the same code again, if it is free (else an error with "taken")
//!   -> {"t":"info", ...}                 shown in the public list
//!   -> {"t":"join","code":"MOTH"}        <- {"t":"joined","id":7,"host":3,"you":..} or {"t":"error","why":".."}
//!                                        host gets {"t":"peer","id":7}
//!   -> {"t":"to","id":7,"d":any}         that member gets {"t":"from","id":3,"d":any}
//!   -> {"t":"list"}                      <- {"t":"rooms","rooms":[..]}
//!   -> {"t":"hi"}                        keeps the line open
//!                                        others get {"t":"gone","id":7} when someone leaves

use crate::{tls, ws};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::BufReader;
use std::net::{IpAddr, TcpStream};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

pub struct Hub {
    state: Mutex<State>,
    /// Address for friends on the same network, if there is one.
    at: Option<String>,
}

#[derive(Default)]
struct State {
    next: u64,
    seed: u64,
    peers: HashMap<u64, Peer>,
    rooms: HashMap<String, Room>,
}
struct Peer {
    out: Arc<Mutex<TcpStream>>,
    room: Option<String>,
    /// Where others on the same network reach this player.
    ip: Option<String>,
}
struct Room {
    host: u64,
    members: Vec<u64>,
    info: Option<Value>,
}

/// Easy to say, easy to type, no lookalikes.
const LETTERS: &[u8] = b"ABCDEFGHJKLMNPRSTUVWXYZ";
const ROOM_CAP: usize = 16;

/// An address within a home network. Whoever sits at this computer is at ours.
fn near(ip: IpAddr) -> Option<String> {
    let ip = ip.to_canonical();
    match if ip.is_loopback() { tls::lan_ip()? } else { ip } {
        IpAddr::V4(a) if a.is_private() || a.is_link_local() => Some(a.to_string()),
        IpAddr::V6(a) if a.is_unique_local() => Some(a.to_string()),
        _ => None,
    }
}

impl State {
    fn code(&mut self) -> String {
        loop {
            let mut s = String::new();
            for _ in 0..4 {
                // xorshift; the codes are names, not secrets.
                self.seed ^= self.seed << 13;
                self.seed ^= self.seed >> 7;
                self.seed ^= self.seed << 17;
                s.push(LETTERS[(self.seed >> 20) as usize % LETTERS.len()] as char);
            }
            if !self.rooms.contains_key(&s) {
                return s;
            }
        }
    }
    fn tell(&self, id: u64, v: &Value) {
        if let Some(p) = self.peers.get(&id) {
            if let Ok(s) = p.out.lock() {
                let _ = ws::send(&s, 1, v.to_string().as_bytes());
            }
        }
    }
    fn leave(&mut self, id: u64) {
        let Some(code) = self.peers.get_mut(&id).and_then(|p| p.room.take()) else { return };
        let Some(room) = self.rooms.get_mut(&code) else { return };
        room.members.retain(|m| *m != id);
        let (rest, closed) = (room.members.clone(), room.host == id);
        for m in &rest {
            self.tell(*m, &json!({"t": "gone", "id": id}));
        }
        if closed {
            // Players already connected to each other do not need the room any more.
            for m in rest {
                if let Some(p) = self.peers.get_mut(&m) {
                    p.room = None;
                }
            }
            self.rooms.remove(&code);
        }
    }
}

impl Hub {
    pub fn new(at: Option<String>) -> Hub {
        Hub { state: Mutex::default(), at }
    }
    /// `direct`: no other server passes this connection on to us.
    pub fn talk(&self, stream: TcpStream, mut rd: BufReader<TcpStream>, direct: bool) -> std::io::Result<()> {
        stream.set_write_timeout(Some(std::time::Duration::from_secs(5)))?;
        let ip = tls::whose(&stream).filter(|_| direct).and_then(near);
        let id = {
            let mut s = self.state.lock().unwrap();
            if s.seed == 0 {
                s.seed = SystemTime::now().duration_since(UNIX_EPOCH).map_or(1, |d| d.as_nanos() as u64) | 1;
            }
            s.next += 1;
            let id = s.next;
            s.peers.insert(id, Peer { out: Arc::new(Mutex::new(stream.try_clone()?)), room: None, ip });
            id
        };
        while let Ok(Some(text)) = ws::read(&stream, &mut rd) {
            if let Ok(v) = serde_json::from_str::<Value>(&text) {
                self.handle(id, v);
            }
        }
        let mut s = self.state.lock().unwrap();
        s.leave(id);
        s.peers.remove(&id);
        Ok(())
    }

    fn handle(&self, id: u64, v: Value) {
        let mut s = self.state.lock().unwrap();
        match v["t"].as_str().unwrap_or("") {
            "host" => {
                s.leave(id);
                let want = v["code"].as_str().unwrap_or("").trim().to_uppercase();
                let valid = want.len() == 4 && want.bytes().all(|b| LETTERS.contains(&b));
                let code = match valid {
                    true if s.rooms.contains_key(&want) => {
                        s.tell(id, &json!({"t": "error", "why": "Mã phòng này đang được sử dụng.", "taken": true}));
                        return;
                    }
                    true => want,
                    false => s.code(),
                };
                s.rooms.insert(code.clone(), Room { host: id, members: vec![id], info: None });
                s.peers.get_mut(&id).unwrap().room = Some(code.clone());
                s.tell(id, &json!({"t": "room", "code": code, "id": id, "at": self.at, "you": s.peers[&id].ip}));
            }
            "info" => {
                let code = s.peers[&id].room.clone();
                if let Some(r) = code.and_then(|c| s.rooms.get_mut(&c)) {
                    if r.host == id {
                        r.info = Some(v["d"].clone()).filter(|d| !d.is_null());
                    }
                }
            }
            "join" => {
                let code = v["code"].as_str().unwrap_or("").trim().to_uppercase();
                s.leave(id);
                let why = match s.rooms.get_mut(&code) {
                    None => Some("Không có phòng nào mang mã đó."),
                    Some(r) if r.members.len() >= ROOM_CAP => Some("Phòng này đã đầy."),
                    Some(r) => {
                        r.members.push(id);
                        None
                    }
                };
                if let Some(why) = why {
                    s.tell(id, &json!({"t": "error", "why": why}));
                    return;
                }
                let host = s.rooms[&code].host;
                s.peers.get_mut(&id).unwrap().room = Some(code);
                s.tell(id, &json!({"t": "joined", "id": id, "host": host, "you": s.peers[&id].ip}));
                s.tell(host, &json!({"t": "peer", "id": id}));
            }
            "to" => {
                let to = v["id"].as_u64().unwrap_or(0);
                let same = s.peers[&id].room.is_some() && s.peers.get(&to).is_some_and(|p| p.room == s.peers[&id].room);
                if same {
                    s.tell(to, &json!({"t": "from", "id": id, "d": v["d"]}));
                }
            }
            "list" => {
                let rooms: Vec<Value> = s
                    .rooms
                    .iter()
                    .filter_map(|(c, r)| r.info.as_ref().map(|i| json!({"code": c, "info": i})))
                    .take(50)
                    .collect();
                s.tell(id, &json!({"t": "rooms", "rooms": rooms}));
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_home_addresses_are_told() {
        for (ip, told) in [("192.168.1.7", true), ("10.0.0.2", true), ("172.20.1.1", true), ("::ffff:192.168.1.7", true), ("fd12::7", true), ("8.8.8.8", false), ("172.32.0.1", false), ("2001:db8::1", false)] {
            assert_eq!(near(ip.parse().unwrap()).is_some(), told, "{ip}");
        }
    }
}
