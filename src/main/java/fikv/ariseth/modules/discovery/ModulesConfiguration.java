package fikv.ariseth.modules.discovery;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

import fikv.ariseth.modules.ModulesProperties;

/** Registers {@link ModulesProperties} ({@code ariseth.modules.*}). */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(ModulesProperties.class)
public class ModulesConfiguration {
}
