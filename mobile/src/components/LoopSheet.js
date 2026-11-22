// B130: the loop drawer (hold Capture or Loop): loop the last or next 30 s,
// 1 min or 5 min, start or end the loop here, save it as a moment on the
// canvas, take a screenshot, stop looping.
import { Pressable, Text, View } from "react-native";
import { colors, MONO, ui } from "../theme";
import Sheet from "./Sheet";
import { LENGTHS, clock } from "../loop";

function Row({ label, side, onPress, disabled, tone }) {
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      accessibilityLabel={side ? `${label}, ${side}` : label}
      style={({ pressed }) => ({ minHeight: 48, flexDirection: "row", alignItems: "center", borderTopWidth: 1, borderColor: colors.line, opacity: disabled ? 0.35 : pressed ? 0.6 : 1 })}
    >
      <Text style={{ flex: 1, color: tone || colors.text, fontSize: 15 }}>{label}</Text>
      {side ? <Text style={{ color: colors.mute, fontSize: 12, fontFamily: MONO }}>{side}</Text> : null}
    </Pressable>
  );
}

function Lengths({ title, pick, on, onPick }) {
  return (
    <View style={{ marginBottom: 10 }}>
      <Text style={[ui.kicker, { color: colors.mute }]}>{title}</Text>
      <View style={{ flexDirection: "row", gap: 6 }}>
        {LENGTHS.map((l) => {
          const active = on === `${pick}:${l.secs}`;
          return (
            <Pressable
              key={l.secs}
              onPress={() => onPick(pick, l.secs)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`Loop ${title.toLowerCase()} ${l.label}`}
              style={{ flex: 1, height: 44, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: active ? colors.accent : colors.line, borderRadius: 2 }}
            >
              <Text style={{ color: active ? colors.accent : colors.text, fontSize: 12, fontWeight: "600", letterSpacing: 1.2, textTransform: "uppercase" }}>{l.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export default function LoopSheet({ visible, onClose, now, loop, picked, onLength, onStart, onEnd, onSave, onShot, onStop, canSave }) {
  return (
    <Sheet visible={visible} onClose={onClose} title={now != null ? `Now ${clock(now)}` : "Loop"} kicker="Loop">
      <Lengths title="The last" pick="last" on={picked} onPick={onLength} />
      <Lengths title="The next" pick="next" on={picked} onPick={onLength} />
      <Row label="Start loop here" side={now != null ? clock(now) : ""} onPress={onStart} />
      <Row label="End loop here" side={loop ? clock(loop.b) : "—"} onPress={onEnd} />
      <Row label="Save as a moment on the canvas" side={loop ? `${clock(loop.a)}–${clock(loop.b)}` : ""} disabled={!loop || !canSave} onPress={onSave} />
      <Row label="Screenshot" onPress={onShot} />
      <Row label="Stop looping" disabled={!loop} tone={colors.bad} onPress={onStop} />
    </Sheet>
  );
}
