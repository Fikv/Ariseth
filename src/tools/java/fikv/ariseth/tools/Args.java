package fikv.ariseth.tools;

import java.util.LinkedHashMap;
import java.util.Map;

/** Minimal {@code --name value} argument parsing for the dev tools. */
final class Args {

	private Args() {
	}

	static Map<String, String> parse(String[] args) {
		Map<String, String> out = new LinkedHashMap<>();
		for (int i = 0; i < args.length; i++) {
			String k = args[i];
			if (!k.startsWith("--") || i + 1 >= args.length) {
				fail("bad argument '" + k + "' (expected --name value)");
			}
			out.put(k.substring(2), args[++i]);
		}
		return out;
	}

	static String require(Map<String, String> a, String name) {
		String v = a.get(name);
		if (v == null || v.isBlank()) {
			fail("missing -P" + name);
		}
		return v.strip();
	}

	static void fail(String message) {
		System.err.println(message);
		System.exit(2);
	}
}
