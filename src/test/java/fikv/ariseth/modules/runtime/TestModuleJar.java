package fikv.ariseth.modules.runtime;

import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.CodeSource;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.jar.Attributes;
import java.util.jar.JarOutputStream;
import java.util.jar.Manifest;

/**
 * Builds a tiny runnable module backend jar at test time: it contains only a manifest whose
 * {@code Main-Class} is {@link FakeModuleMain} and whose {@code Class-Path} points (as absolute file: URLs)
 * at the test JVM's class path, so grpc-netty-shaded, protobuf, the generated stubs and the test classes
 * are all available to {@code java -jar}.
 */
public final class TestModuleJar {

	private TestModuleJar() {
	}

	/** Writes the jar to {@code jar} (parent directories are created) and returns it. */
	public static Path build(Path jar) throws IOException {
		Files.createDirectories(jar.toAbsolutePath().getParent());
		Set<String> urls = new LinkedHashSet<>();
		String cp = System.getProperty("java.class.path", "");
		for (String entry : cp.split(File.pathSeparator)) {
			if (!entry.isBlank()) {
				add(urls, Path.of(entry));
			}
		}
		// Fallback in case the runner uses a launcher jar instead of a plain class path.
		for (Class<?> c : new Class<?>[] { FakeModuleMain.class, fikv.ariseth.modules.proto.v1.ModuleServiceGrpc.class,
				io.grpc.Server.class, io.grpc.netty.shaded.io.grpc.netty.NettyServerBuilder.class,
				io.grpc.stub.StreamObserver.class, io.grpc.protobuf.ProtoUtils.class, com.google.protobuf.Message.class }) {
			CodeSource src = c.getProtectionDomain().getCodeSource();
			if (src != null && src.getLocation() != null) {
				try {
					add(urls, Path.of(src.getLocation().toURI()));
				} catch (URISyntaxException | IllegalArgumentException ignored) {
					// not a file location
				}
			}
		}
		Manifest mf = new Manifest();
		Attributes a = mf.getMainAttributes();
		a.put(Attributes.Name.MANIFEST_VERSION, "1.0");
		a.put(Attributes.Name.MAIN_CLASS, FakeModuleMain.class.getName());
		a.put(Attributes.Name.CLASS_PATH, String.join(" ", urls));
		try (OutputStream out = Files.newOutputStream(jar); JarOutputStream j = new JarOutputStream(out, mf)) {
			// manifest only
		}
		return jar;
	}

	private static void add(Set<String> urls, Path p) {
		Path abs = p.toAbsolutePath().normalize();
		if (Files.exists(abs)) {
			urls.add(abs.toUri().toString());
		}
	}
}
