Pod::Spec.new do |s|
  s.name = 'BudgieFinanceEngine'
  s.version = '1.0.0'
  s.summary = 'On-device finance tool comparison'
  s.license = 'Proprietary'
  s.author = 'budgie'
  s.homepage = 'https://www.budgie.at'
  s.platforms = { :ios => '17.0' }
  s.swift_version = '5.9'
  s.source = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{h,mm,swift}'
  s.libraries = 'c++'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'CLANG_CXX_LANGUAGE_STANDARD' => 'c++17',
    'OTHER_CPLUSPLUSFLAGS' => '$(inherited) -ffp-contract=off',
    'GCC_ENABLE_CPP_EXCEPTIONS' => 'YES',
    'HEADER_SEARCH_PATHS' => '$(inherited) "$(PODS_TARGET_SRCROOT)/../../../../finance-engine/cpp"'
  }
end
