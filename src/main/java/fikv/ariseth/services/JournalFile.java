package fikv.ariseth.services;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Lenient parser/serializer of a journal entry file: a small YAML frontmatter
 * (mood, energy, tags, gratitude) followed by a markdown body. Unknown frontmatter
 * keys are kept verbatim (with their continuation lines) and written back.
 */
public final class JournalFile {

	/** one frontmatter key: its first line plus the lines that belong to it (block lists, indented text) */
	private static final Pattern KEY_LINE = Pattern.compile("^([A-Za-z0-9_][A-Za-z0-9_ -]*?)\\s*:(.*)$");

	public record Parsed(
			Integer mood,
			Integer energy,
			List<String> tags,
			List<String> gratitude,
			List<String> extraLines,
			String body
	) {}

	private JournalFile() {}

	public static Parsed parse(String text) {
		String src = text == null ? "" : text;
		if (src.startsWith("﻿")) {
			src = src.substring(1);
		}
		String[] lines = src.split("\n", -1);
		if (lines.length == 0 || !lines[0].stripTrailing().equals("---")) {
			return new Parsed(null, null, List.of(), List.of(), List.of(), src);
		}
		int close = -1;
		for (int i = 1; i < lines.length; i++) {
			String l = lines[i].stripTrailing();
			if (l.equals("---") || l.equals("...")) {
				close = i;
				break;
			}
		}
		if (close < 0) {
			return new Parsed(null, null, List.of(), List.of(), List.of(), src);
		}
		StringBuilder body = new StringBuilder();
		for (int i = close + 1; i < lines.length; i++) {
			body.append(lines[i]);
			if (i < lines.length - 1) {
				body.append('\n');
			}
		}

		Integer mood = null;
		Integer energy = null;
		List<String> tags = new ArrayList<>();
		List<String> gratitude = new ArrayList<>();
		List<String> extra = new ArrayList<>();

		int i = 1;
		while (i < close) {
			String line = lines[i].replace("\r", "");
			Matcher m = KEY_LINE.matcher(line);
			int j = i + 1;
			if (m.matches()) {
				while (j < close && !KEY_LINE.matcher(lines[j].replace("\r", "")).matches()) {
					j++;
				}
			}
			if (!m.matches()) {
				if (!line.isBlank()) {
					extra.add(line);
				}
				i = j;
				continue;
			}
			String key = m.group(1).trim().toLowerCase();
			String value = m.group(2).trim();
			switch (key) {
				case "mood" -> mood = parseScale(value);
				case "energy" -> energy = parseScale(value);
				case "tags" -> tags = readList(value, lines, i + 1, j);
				case "gratitude" -> gratitude = readList(value, lines, i + 1, j);
				default -> {
					for (int k = i; k < j; k++) {
						String raw = lines[k].replace("\r", "");
						if (!raw.isBlank()) {
							extra.add(raw);
						}
					}
				}
			}
			i = j;
		}
		return new Parsed(mood, energy, tags, gratitude, extra, body.toString());
	}

	public static String serialize(Integer mood, Integer energy, List<String> tags, List<String> gratitude,
			List<String> extraLines, String body) {
		StringBuilder fm = new StringBuilder();
		if (mood != null) {
			fm.append("mood: ").append(mood).append('\n');
		}
		if (energy != null) {
			fm.append("energy: ").append(energy).append('\n');
		}
		appendList(fm, "tags", tags);
		appendList(fm, "gratitude", gratitude);
		if (extraLines != null) {
			for (String l : extraLines) {
				fm.append(l).append('\n');
			}
		}
		String b = body == null ? "" : body;
		if (fm.length() == 0) {
			return b;
		}
		return "---\n" + fm + "---\n" + b;
	}

	private static void appendList(StringBuilder sb, String key, List<String> items) {
		if (items == null || items.isEmpty()) {
			return;
		}
		List<String> out = new ArrayList<>();
		for (String it : items) {
			String t = clean(it);
			if (!t.isEmpty()) {
				out.add(quoteIfNeeded(t));
			}
		}
		if (!out.isEmpty()) {
			sb.append(key).append(": [").append(String.join(", ", out)).append("]\n");
		}
	}

	private static String clean(String s) {
		return s == null ? "" : s.replace('\n', ' ').replace('\r', ' ').trim();
	}

	private static String quoteIfNeeded(String s) {
		boolean plain = !s.isEmpty() && s.chars().noneMatch(c -> ",[]{}:#\"'&*!|>%@`".indexOf(c) >= 0)
				&& !s.startsWith("-") && !s.startsWith("?");
		if (plain) {
			return s;
		}
		return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
	}

	static Integer parseScale(String raw) {
		String v = unquote(raw.trim());
		if (v.isEmpty()) {
			return null;
		}
		try {
			double d = Double.parseDouble(v);
			if (d != Math.rint(d)) {
				return null;
			}
			int n = (int) d;
			return n >= 1 && n <= 5 ? n : null;
		} catch (NumberFormatException e) {
			return null;
		}
	}

	/** inline "[a, b]", a bare "a, b", or block items "- a" on the following lines */
	private static List<String> readList(String inline, String[] lines, int from, int to) {
		List<String> out = new ArrayList<>();
		String v = inline;
		int hash = indexOfComment(v);
		if (hash >= 0) {
			v = v.substring(0, hash).trim();
		}
		if (!v.isEmpty()) {
			if (v.startsWith("[")) {
				v = v.substring(1);
				int end = v.lastIndexOf(']');
				if (end >= 0) {
					v = v.substring(0, end);
				}
			}
			for (String part : splitInline(v)) {
				add(out, part);
			}
		}
		for (int k = from; k < to; k++) {
			String l = lines[k].replace("\r", "").trim();
			if (l.startsWith("-")) {
				add(out, l.substring(1));
			}
		}
		return out;
	}

	private static int indexOfComment(String v) {
		boolean q = false;
		char quote = 0;
		for (int i = 0; i < v.length(); i++) {
			char c = v.charAt(i);
			if (q) {
				if (c == '\\' && quote == '"') {
					i++;
				} else if (c == quote) {
					q = false;
				}
			} else if (c == '"' || c == '\'') {
				q = true;
				quote = c;
			} else if (c == '#' && (i == 0 || v.charAt(i - 1) == ' ')) {
				return i;
			}
		}
		return -1;
	}

	private static List<String> splitInline(String v) {
		List<String> parts = new ArrayList<>();
		StringBuilder cur = new StringBuilder();
		boolean q = false;
		char quote = 0;
		for (int i = 0; i < v.length(); i++) {
			char c = v.charAt(i);
			if (q) {
				cur.append(c);
				if (c == '\\' && quote == '"' && i + 1 < v.length()) {
					cur.append(v.charAt(++i));
				} else if (c == quote) {
					q = false;
				}
			} else if (c == '"' || c == '\'') {
				q = true;
				quote = c;
				cur.append(c);
			} else if (c == ',') {
				parts.add(cur.toString());
				cur.setLength(0);
			} else {
				cur.append(c);
			}
		}
		parts.add(cur.toString());
		return parts;
	}

	private static void add(List<String> out, String raw) {
		String t = unquote(raw.trim());
		if (t.startsWith("#")) {
			t = t.substring(1).trim();
		}
		if (!t.isEmpty()) {
			out.add(t);
		}
	}

	private static String unquote(String s) {
		if (s.length() >= 2) {
			char f = s.charAt(0);
			char l = s.charAt(s.length() - 1);
			if (f == '"' && l == '"') {
				return s.substring(1, s.length() - 1).replace("\\\"", "\"").replace("\\\\", "\\");
			}
			if (f == '\'' && l == '\'') {
				return s.substring(1, s.length() - 1).replace("''", "'");
			}
		}
		return s;
	}
}
