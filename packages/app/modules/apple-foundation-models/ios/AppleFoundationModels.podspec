Pod::Spec.new do |s|
  s.name           = 'AppleFoundationModels'
  s.version        = '1.0.0'
  s.summary        = 'On-device Apple Foundation Models language model for the finance chat'
  s.license        = 'MIT'
  s.author         = 'budgie'
  s.homepage       = 'https://www.budgie.at'
  s.platforms      = { :ios => '17.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true
  s.weak_frameworks = 'FoundationModels'
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    'OTHER_SWIFT_FLAGS' => '$(inherited) -Xfrontend -disable-autolink-framework -Xfrontend FoundationModels'
  }
end
