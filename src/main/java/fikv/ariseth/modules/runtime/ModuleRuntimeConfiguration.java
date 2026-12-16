package fikv.ariseth.modules.runtime;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/** Registers {@link ModuleRuntimeProperties}. */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(ModuleRuntimeProperties.class)
public class ModuleRuntimeConfiguration {
}
